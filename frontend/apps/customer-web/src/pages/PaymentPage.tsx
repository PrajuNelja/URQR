import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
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
  createCustomerServiceRequest,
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
import {
  CHAIR_ROUTE_SENTINEL,
  formatCustomerSeatLabel,
  useSessionStore,
} from "../stores/sessionStore";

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
  const qrToken = useSessionStore((state) => state.qrToken);
  const storedMethod = useSessionStore((state) => state.selectedPaymentMethod);
  const setPaymentSelection = useSessionStore(
    (state) => state.setPaymentSelection,
  );
  const savePendingBillBatch = useSessionStore(
    (state) => state.savePendingBillBatch,
  );
  const recordSettledBillBatch = useSessionStore(
    (state) => state.recordSettledBillBatch,
  );
  const getPendingBillOrderIds = useSessionStore(
    (state) => state.getPendingBillOrderIds,
  );
  const markCashSubmitted = useSessionStore((state) => state.markCashSubmitted);
  const settledOrderIds = useSessionStore((state) => state.settledOrderIds);
  const cashSubmittedOrderIds = useSessionStore((state) => state.cashSubmittedOrderIds);

  const trackingToken = searchToken ?? storedToken ?? "";
  const [breakdownOpen, setBreakdownOpen] = useState(true);
  const [method, setMethod] = useState<CustomerPaymentMethod>(storedMethod);
  const [cashRequestedOrderId, setCashRequestedOrderId] = useState<string | null>(null);
  const cashRequested =
    cashRequestedOrderId === orderId ||
    cashSubmittedOrderIds.includes(orderId);
  const [paymentIntentState, setPaymentIntentState] = useState<{
    orderId: string;
    intent: PublicPaymentIntentResponse;
  } | null>(null);
  const paymentIntent =
    paymentIntentState?.orderId === orderId ? paymentIntentState.intent : null;
  const [groupPaymentIntent, setGroupPaymentIntent] =
    useState<GroupPaymentIntentResponse | null>(null);
  const settledRedirectOrderRef = useRef<string | null>(null);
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
      !isOrderSettledPaid(entry.order) &&
      !settledOrderIds.includes(entry.order.orderId),
  );

  const { data: order, isLoading, isError, error, refetch } = useQuery({
    queryKey: customerQueryKeys.order(orderId, trackingToken),
    queryFn: ({ signal }) => fetchPublicOrder(orderId, trackingToken, signal),
    enabled: Boolean(orderId && trackingToken),
    staleTime: 0,
    refetchInterval:
      paymentIntent?.status === "PENDING" || cashRequested ? 3000 : false,
  });

  const isCurrentOrderPaid = Boolean(
    order &&
      (isOrderSettledPaid(order) || settledOrderIds.includes(order.orderId)),
  );

  const paymentCandidates = [
    ...(order &&
    order.kitchenStatus !== "CANCELLED" &&
    !isCurrentOrderPaid
      ? [{ order, trackingToken }]
      : []),
    ...otherUnpaidOrders,
  ];
  const selectedPaymentOrders = paymentCandidates;
  const selectedCurrentOrderCancelled =
    selectedPaymentOrders.length === 1 &&
    selectedPaymentOrders[0].order.orderId === orderId &&
    order?.kitchenStatus === "CANCELLED";
  const selectedTotalPaise = selectedPaymentOrders.reduce(
    (total, entry) => total + entry.order.totalPaise,
    0,
  );

  const selectedOrderIdsKey = selectedPaymentOrders
    .map((entry) => entry.order.orderId)
    .join(",");

  useEffect(() => {
    if (!selectedOrderIdsKey) return;
    const ids = selectedOrderIdsKey.split(",").filter(Boolean);
    if (ids.length > 1) {
      savePendingBillBatch(ids);
    }
  }, [savePendingBillBatch, selectedOrderIdsKey]);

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
                  ...(event.receiptNumber ? { receiptNumber: event.receiptNumber } : {}),
                  ...(event.settledBy ? { settledBy: event.settledBy } : {}),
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
        recordSettledBillBatch([
          orderId,
          ...getPendingBillOrderIds(orderId),
          ...selectedPaymentOrders.map((entry) => entry.order.orderId),
        ]);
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
      if (intent.method === "CASH") {
        markCashSubmitted(selectedPaymentOrders.map((entry) => entry.order.orderId));
        setCashRequestedOrderId(orderId);
      }
    },
    onError: () => {
      groupIdempotencyKeyRef.current = null;
    },
  });

  const cashSettlementMutation = useMutation({
    mutationFn: async () => {
      const resolvedHotel =
        hotelCode || (order?.chairCode ? CHAIR_ROUTE_SENTINEL : "");
      const resolvedTable =
        tableCode || order?.chairCode || order?.tableCode || "";
      if (!resolvedHotel || !resolvedTable) {
        throw new Error("Chair details are missing. Please call your waiter.");
      }

      const orderNumbers = selectedPaymentOrders
        .map((entry) => `#${entry.order.orderNumber}`)
        .join(", ");
      const formattedTotal = formatINR(selectedTotalPaise);
      const message = `Cash Settlement Requested (${formattedTotal}) for ${orderNumbers || `#${order?.orderNumber ?? orderId}`}`;

      if (selectedPaymentOrders.length > 1) {
        const key = groupIdempotencyKeyRef.current ?? createIdempotencyKey();
        groupIdempotencyKeyRef.current = key;
        const grouped = await createGroupedPublicPaymentIntent(
          selectedPaymentOrders.map((entry) => ({
            orderId: entry.order.orderId,
            trackingToken: entry.trackingToken,
          })),
          "CASH",
          key,
        );
        setGroupPaymentIntent(grouped);
      }

      try {
        return await createCustomerServiceRequest(
          resolvedHotel,
          resolvedTable,
          {
            requestType: "BILL_SETTLEMENT",
            message: message.slice(0, 500),
          },
          { qrToken: qrToken ?? undefined },
        );
      } catch (err) {
        if (
          isCustomerApiError(err) &&
          (err.status === 401 || err.status === 404) &&
          selectedPaymentOrders.length > 0
        ) {
          const key = groupIdempotencyKeyRef.current ?? createIdempotencyKey();
          groupIdempotencyKeyRef.current = key;
          const fallbackIntent = await createGroupedPublicPaymentIntent(
            selectedPaymentOrders.map((entry) => ({
              orderId: entry.order.orderId,
              trackingToken: entry.trackingToken,
            })),
            "CASH",
            key,
          );
          setGroupPaymentIntent(fallbackIntent);
          return null;
        }
        throw err;
      }
    },
    onSuccess: () => {
      setPaymentSelection("CASH");
      markCashSubmitted(selectedPaymentOrders.map((entry) => entry.order.orderId));
      setCashRequestedOrderId(orderId);
    },
    onError: () => {
      groupIdempotencyKeyRef.current = null;
    },
  });

  const isOrderPaidFromServer = isOrderSettledPaid(order);
  const serverPaymentMode = order?.paymentMethod ?? order?.paymentMode;
  const groupOrderIdsKey = (groupPaymentIntent?.orderIds ?? []).join(",");

  useEffect(() => {
    if (!isOrderPaidFromServer || settledRedirectOrderRef.current === orderId) {
      return;
    }
    settledRedirectOrderRef.current = orderId;
    setPaymentSelection(
      (serverPaymentMode?.toUpperCase() as CustomerPaymentMethod) || method,
    );
    const sessionSnapshot = useSessionStore.getState();
    const activeHotelCode = sessionSnapshot.hotelCode;
    const activeTableCode = sessionSnapshot.tableCode;
    const unsettledHistoryIds =
      activeHotelCode && activeTableCode
        ? sessionSnapshot.orderHistory
            .filter(
              (entry) =>
                entry.hotelCode === activeHotelCode &&
                entry.tableCode === activeTableCode &&
                !sessionSnapshot.settledOrderIds.includes(entry.orderId),
            )
            .map((entry) => entry.orderId)
        : [];
    const batchIds = Array.from(
      new Set([
        orderId,
        ...getPendingBillOrderIds(orderId),
        ...selectedOrderIdsKey.split(",").filter(Boolean),
        ...groupOrderIdsKey.split(",").filter(Boolean),
        ...unsettledHistoryIds,
      ]),
    );
    recordSettledBillBatch(batchIds);
    for (const batchId of batchIds) {
      if (batchId !== orderId) {
        const sibToken = useSessionStore
          .getState()
          .getTrackingTokenForOrder(batchId);
        if (sibToken) {
          void queryClient.invalidateQueries({
            queryKey: customerQueryKeys.order(batchId, sibToken),
          });
        }
      }
    }
    void navigate({
      to: "/order/$orderId/confirmed",
      params: { orderId },
      ...(trackingToken ? { search: { token: trackingToken } } : {}),
    });
  }, [
    getPendingBillOrderIds,
    groupOrderIdsKey,
    isOrderPaidFromServer,
    method,
    navigate,
    orderId,
    queryClient,
    recordSettledBillBatch,
    selectedOrderIdsKey,
    serverPaymentMode,
    setPaymentSelection,
    trackingToken,
  ]);

  const displayTable = formatCustomerSeatLabel({
    hotelCode,
    tableCode,
    chairCode: order?.chairCode,
    tableLabel: order?.tableLabel,
  });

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
    intentMutation.isPending ||
    groupedIntentMutation.isPending ||
    cashSettlementMutation.isPending;
  const checkoutLinkHref =
    paymentIntent?.upiUri ??
    paymentIntent?.upiUrl ??
    paymentIntent?.paymentUrl ??
    null;

  const ctaLabel = isPaymentBusy
    ? "Notifying Waiter..."
    : method === "CASH"
      ? cashRequested
        ? "Check Cash Confirmation"
        : "Pay Cash via Waiter"
      : isIntentOpenForMethod
        ? "Check Payment Status"
        : method === "UPI"
          ? "Pay via UPI"
          : "Pay via Card";

  const CtaIcon =
    method === "CASH"
      ? cashRequested
        ? RefreshCw
        : CashPayIcon
      : isIntentOpenForMethod
        ? RefreshCw
        : method === "UPI"
          ? UpiQrIcon
          : CardPaymentIcon;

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
    cashSettlementMutation.reset();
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

    if (method === "CASH") {
      if (cashRequested) {
        void refetch();
        return;
      }
      cashSettlementMutation.mutate();
      return;
    }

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
            className={`flex w-full cursor-pointer items-center justify-center gap-2 rounded-full px-4 py-3 text-[14px] font-semibold leading-[20px] transition-colors duration-100 disabled:cursor-not-allowed disabled:opacity-70 ${
              method === "CASH"
                ? "bg-[#B45309] text-white hover:bg-[#92400E]"
                : "bg-[var(--urqr-primary)] text-[var(--urqr-on-primary)] hover:bg-[var(--urqr-primary-active)]"
            }`}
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
          message="Your order tracking link is missing or expired. Please scan the chair QR again."
          onRetry={
            hotelCode === CHAIR_ROUTE_SENTINEL && tableCode
              ? () =>
                  void navigate({
                    to: "/c/$chairCode",
                    params: { chairCode: tableCode },
                    ...(qrToken ? { search: { t: qrToken } } : {}),
                  })
              : hotelCode && tableCode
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
            discountPaise={selectedPaymentOrders.reduce(
              (sum, entry) => sum + (entry.order.discountPaise ?? 0),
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
            items={selectedPaymentOrders.flatMap((entry) =>
              entry.order.items.filter((item) => item.kitchenStatus !== "CANCELLED"),
            )}
            orderNumber={selectedPaymentOrders
              .map((entry) => entry.order.orderNumber)
              .join(", ")}
            expanded={breakdownOpen}
            onToggle={() => setBreakdownOpen((prev) => !prev)}
          />

          {paymentCandidates.length > 1 ? (
            <section
              aria-label="Unified chair bill"
              data-testid="unified-chair-bill"
              className="flex items-center justify-between gap-3 rounded-[12px] border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-3.5 py-2.5 text-xs"
            >
              <span className="font-semibold text-[var(--urqr-text)]">
                Single Chair Bill ({paymentCandidates.length} rounds combined)
              </span>
              <span
                data-testid="selected-payment-total"
                className="shrink-0 font-[var(--urqr-font-mono)] font-bold tabular-nums text-[var(--urqr-primary-active)]"
              >
                {formatINR(selectedTotalPaise)}
              </span>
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

            {(method === "CASH"
              ? cashSettlementMutation.isError
              : intentMutation.isError || groupedIntentMutation.isError) ? (
              <div
                role="alert"
                data-testid="payment-intent-error"
                className="flex flex-col gap-2 rounded-[12px] border border-[var(--urqr-error-border)] bg-[var(--urqr-error-bg)] px-3.5 py-3 text-xs text-[var(--urqr-error)]"
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span className="leading-relaxed">
                      {(() => {
                        const err =
                          method === "CASH"
                            ? cashSettlementMutation.error
                            : intentMutation.error ?? groupedIntentMutation.error;
                        if (method === "CASH") {
                          if (err instanceof Error && err.message) {
                            return err.message;
                          }
                          return "Could not notify your waiter right now. Please tap Retry or call your waiter.";
                        }
                        if (isCustomerApiError(err)) {
                          return err.status === 401 ||
                            err.status === 404 ||
                            err.status === 501
                            ? "Online UPI/Card checkout is not enabled on this server yet. You can pay cash directly to your waiter."
                            : err.message;
                        }
                        if (err instanceof Error && err.message) {
                          return err.message;
                        }
                        return "Could not start payment. Please retry or pay with Cash.";
                      })()}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (method === "CASH") {
                        cashSettlementMutation.mutate();
                      } else if (paymentCandidates.length > 1) {
                        groupedIntentMutation.mutate(method);
                      } else {
                        intentMutation.mutate(method);
                      }
                    }}
                    className="shrink-0 cursor-pointer font-semibold underline"
                  >
                    Retry
                  </button>
                </div>
                {method !== "CASH" ? (
                  <button
                    type="button"
                    onClick={() => handleSelectMethod("CASH")}
                    className="inline-flex cursor-pointer items-center justify-center gap-1.5 self-start rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-3 py-1 text-[11px] font-semibold text-[var(--urqr-text)]"
                  >
                    <CashTenderIcon size={14} strokeWidth={1.6} className="text-[var(--urqr-primary)]" />
                    <span>Switch to Cash</span>
                  </button>
                ) : null}
              </div>
            ) : null}

            {method === "CASH" && cashRequested ? (
              <div
                role="status"
                aria-live="polite"
                data-testid="cash-awaiting-waiter-panel"
                className="flex flex-col gap-3 rounded-[14px] border border-[#F3D9A4] bg-[#FEF6E7] p-4 text-[#7C4A0B] shadow-xs"
              >
                <div className="flex items-center justify-between gap-2.5 flex-wrap">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#D97706] text-white">
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="text-xs sm:text-sm font-extrabold tracking-tight text-[#92400E]">
                      Request Sent to Waiter
                    </span>
                  </div>
                  <span className="rounded-full border border-[#F3D9A4] bg-white px-2.5 py-0.5 font-[var(--urqr-font-mono)] text-xs font-bold tabular-nums text-[#B45309] shrink-0">
                    {formatINR(selectedTotalPaise)}
                  </span>
                </div>
                <p className="text-xs sm:text-[13px] font-medium leading-relaxed text-[#7C4A0B]">
                  Your request went to the waiter. Please keep cash ready—your waiter will visit your chair shortly to collect payment and settle your bill.
                </p>
                <div className="flex items-center gap-1.5 border-t border-[#F3D9A4]/80 pt-2.5 text-[11px] font-semibold text-[#92400E]">
                  <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Payment confirmation will appear automatically once your waiter confirms.</span>
                </div>
              </div>
            ) : method === "CASH" && !cashSettlementMutation.isError ? (
              <div
                data-testid="cash-guidance-banner"
                className="flex items-start gap-2.5 rounded-[12px] border border-[#E6DEC8] bg-[#FAF3E6] px-3.5 py-3 text-xs text-[#5C493A]"
              >
                <CashTenderIcon size={17} strokeWidth={1.7} className="mt-0.5 shrink-0 text-[#B45309]" />
                <div className="min-w-0 space-y-0.5 leading-relaxed">
                  <p className="font-bold text-[#3B2A1E]">
                    Pay Cash to Your Waiter
                  </p>
                  <p className="text-[11.5px] text-[#6B5A4D]">
                    Tap Pay Cash via Waiter below to send your settle-bill request of{" "}
                    <span className="font-[var(--urqr-font-mono)] font-bold text-[#3B2A1E]">
                      {formatINR(selectedTotalPaise)}
                    </span>{" "}
                    directly to your waiter.
                  </p>
                </div>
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
              {groupPaymentIntent && !(method === "CASH" && cashRequested) ? (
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
