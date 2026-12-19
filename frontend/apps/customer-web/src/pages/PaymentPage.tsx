import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { QRCodeSVG } from "qrcode.react";
import {
  AlertCircle,
  ArrowRight,
  Camera,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import {
  detectCardNetwork,
  formatCardExpiryInput,
  formatCardNumberGroups,
  sanitizeCardCvvInput,
  validateCardFormFields,
  type SelfPayCardFormState,
} from "../lib/cardValidation";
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
  type CustomerPaymentCategory,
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
  type WaiterRequestedMode,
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
  const storedCategory = useSessionStore(
    (state) => state.selectedPaymentCategory,
  );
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
  const markWaiterPaymentRequested = useSessionStore(
    (state) => state.markWaiterPaymentRequested,
  );
  const settledOrderIds = useSessionStore((state) => state.settledOrderIds);
  const cashSubmittedOrderIds = useSessionStore(
    (state) => state.cashSubmittedOrderIds,
  );
  const waiterRequestedModes = useSessionStore(
    (state) => state.waiterRequestedModes,
  );

  const trackingToken = searchToken ?? storedToken ?? "";
  const [breakdownOpen, setBreakdownOpen] = useState(true);
  const [selectedCategory, setCategory] = useState<CustomerPaymentCategory>(
    storedCategory === "SELF_PAY" && storedMethod === "CASH"
      ? "WAITER_PAY"
      : storedCategory,
  );
  const [selectedMethod, setMethod] = useState<CustomerPaymentMethod>(
    storedCategory === "SELF_PAY" && storedMethod === "CASH"
      ? "UPI"
      : storedMethod,
  );
  const [waiterRequestState, setWaiterRequestState] = useState<{
    orderId: string;
    mode: WaiterRequestedMode;
  } | null>(null);

  const persistedWaiterMode: WaiterRequestedMode | null =
    waiterRequestedModes[orderId] ??
    (cashSubmittedOrderIds.includes(orderId) ? "WAITER" : null);
  const requestedWaiterMode: WaiterRequestedMode | null =
    waiterRequestState?.orderId === orderId
      ? waiterRequestState.mode
      : persistedWaiterMode;

  const [paymentIntentState, setPaymentIntentState] = useState<{
    orderId: string;
    intent: PublicPaymentIntentResponse;
  } | null>(null);
  const paymentIntent =
    paymentIntentState?.orderId === orderId ? paymentIntentState.intent : null;
  const [groupPaymentIntentState, setGroupPaymentIntentState] = useState<{
    orderId: string;
    intent: GroupPaymentIntentResponse;
  } | null>(null);
  const groupPaymentIntent =
    groupPaymentIntentState?.orderId === orderId
      ? groupPaymentIntentState.intent
      : null;

  const settledRedirectOrderRef = useRef<string | null>(null);
  const groupIdempotencyKeyRef = useRef<string | null>(null);
  const idempotencyKeysRef = useRef<
    Partial<Record<PublicPaymentIntentMethod, string>>
  >({});
  const upiScanInputRef = useRef<HTMLInputElement | null>(null);

  const [selfPayCardForm, setSelfPayCardForm] = useState<SelfPayCardFormState>({
    holderName: "",
    cardNumber: "",
    expiry: "",
    cvv: "",
  });
  const [cardValidationNudgeState, setCardValidationNudgeState] = useState<{
    orderId: string;
    message: string;
  } | null>(null);
  const [upiScanFeedbackState, setUpiScanFeedbackState] = useState<{
    orderId: string;
    message: string;
  } | null>(null);
  const cardValidationNudge =
    cardValidationNudgeState?.orderId === orderId
      ? cardValidationNudgeState.message
      : null;
  const upiScanFeedback =
    upiScanFeedbackState?.orderId === orderId
      ? upiScanFeedbackState.message
      : null;
  const setCardValidationNudge = (message: string | null) =>
    setCardValidationNudgeState(message ? { orderId, message } : null);
  const setUpiScanFeedback = (message: string | null) =>
    setUpiScanFeedbackState(message ? { orderId, message } : null);
  const detectedCardNetwork = detectCardNetwork(selfPayCardForm.cardNumber);

  const hasPendingSelfPay =
    paymentIntent?.status === "PENDING" ||
    (groupPaymentIntent?.status === "PENDING" &&
      groupPaymentIntent.method !== "CASH");

  const { data: order, isLoading, isError, error, refetch } = useQuery({
    queryKey: customerQueryKeys.order(orderId, trackingToken),
    queryFn: ({ signal }) => fetchPublicOrder(orderId, trackingToken, signal),
    enabled: Boolean(orderId && trackingToken),
    staleTime: 0,
    refetchInterval: (query) => {
      if (isCustomerApiError(query.state.error) && query.state.error.status === 429) {
        return 30_000;
      }
      return hasPendingSelfPay ||
        Boolean(requestedWaiterMode) ||
        selectedCategory === "WAITER_PAY" ||
        (query.state.data?.selfCheckoutEnabled === false &&
          query.state.data?.payAtCounterEnabled !== false)
        ? 4_000
        : false;
    },
  });

  const category: CustomerPaymentCategory =
    order?.selfCheckoutEnabled === false &&
    selectedCategory === "SELF_PAY" &&
    order.payAtCounterEnabled !== false
      ? "WAITER_PAY"
      : order?.payAtCounterEnabled === false &&
          selectedCategory === "WAITER_PAY" &&
          order.selfCheckoutEnabled !== false
        ? "SELF_PAY"
        : selectedCategory;
  const method: CustomerPaymentMethod =
    order?.payAtCounterEnabled === false &&
    selectedCategory === "WAITER_PAY" &&
    order.selfCheckoutEnabled !== false &&
    selectedMethod === "CASH"
      ? "UPI"
      : selectedMethod;
  const isWaiterRequested =
    category === "WAITER_PAY" && Boolean(requestedWaiterMode);

  const effectiveHotelCode =
    hotelCode || (order?.chairCode ? CHAIR_ROUTE_SENTINEL : "");
  const effectiveTableCode =
    tableCode || order?.chairCode || order?.tableCode || "";

  const { activeOrders: activeTableOrders } = useActiveTableOrders(
    effectiveHotelCode,
    effectiveTableCode,
    undefined,
    {
      sourceOrder:
        orderId && trackingToken ? { orderId, trackingToken } : undefined,
    },
  );
  const otherUnpaidOrders = activeTableOrders.filter(
    (entry) =>
      entry.order.orderId !== orderId &&
      entry.order.kitchenStatus !== "CANCELLED" &&
      !isOrderSettledPaid(entry.order) &&
      !settledOrderIds.includes(entry.order.orderId) &&
      (!order?.chairCode ||
        !entry.order.chairCode ||
        entry.order.chairCode.trim().toUpperCase() ===
          order.chairCode.trim().toUpperCase()),
  );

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
  const isOrderFullyServed = (ord: PublicOrderTrackingExtended): boolean => {
    if (ord.kitchenStatus === "CANCELLED") return true;
    const activeItems = (ord.items ?? []).filter(
      (item) => item.kitchenStatus !== "CANCELLED",
    );
    if (activeItems.length === 0) {
      return ord.kitchenStatus?.trim().toUpperCase() === "SERVED";
    }
    return activeItems.every(
      (item) =>
        (item.kitchenStatus ?? ord.kitchenStatus)?.trim().toUpperCase() ===
        "SERVED",
    );
  };
  const hasMixedServedWithUnserved =
    selectedPaymentOrders.some((entry) => isOrderFullyServed(entry.order)) &&
    selectedPaymentOrders.some((entry) => !isOrderFullyServed(entry.order));
  const selectedTotalPaise = selectedPaymentOrders.reduce(
    (total, entry) => total + entry.order.totalPaise,
    0,
  );
  const waiterLiveMode =
    !isCurrentOrderPaid && order?.waiterPaymentMode
      ? order.waiterPaymentMode
      : null;
  const waiterLiveAmountPaise =
    order?.waiterPaymentAmountPaise && order.waiterPaymentAmountPaise > 0
      ? order.waiterPaymentAmountPaise
      : selectedTotalPaise;
  const waiterLiveUpiUri =
    waiterLiveMode === "UPI"
      ? order?.waiterUpiUri?.trim() ||
        `upi://pay?pa=urqr@upi&pn=${encodeURIComponent(order?.hotelName || "URQR")}&am=${(waiterLiveAmountPaise / 100).toFixed(2)}&cu=INR`
      : null;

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
                  ...(event.kitchenStatus
                    ? { kitchenStatus: event.kitchenStatus }
                    : {}),
                  ...(event.paymentStatus
                    ? { paymentStatus: event.paymentStatus }
                    : {}),
                  ...(event.paymentMode
                    ? {
                        paymentMode: event.paymentMode,
                        paymentMethod: event.paymentMode,
                      }
                    : {}),
                  ...(event.receiptNumber
                    ? { receiptNumber: event.receiptNumber }
                    : {}),
                  ...(event.settledBy ? { settledBy: event.settledBy } : {}),
                  ...(event.waiterPaymentMode !== undefined
                    ? { waiterPaymentMode: event.waiterPaymentMode }
                    : {}),
                  ...(event.waiterUpiUri !== undefined
                    ? { waiterUpiUri: event.waiterUpiUri }
                    : {}),
                  ...(event.waiterPaymentAmountPaise !== undefined
                    ? { waiterPaymentAmountPaise: event.waiterPaymentAmountPaise }
                    : {}),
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
      setPaymentSelection(intent.method, "SELF_PAY");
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
      setGroupPaymentIntentState({ orderId, intent });
      setPaymentSelection(
        intent.method,
        intent.method === "CASH" ? "WAITER_PAY" : "SELF_PAY",
      );
      if (intent.method === "CASH") {
        const orderIds = selectedPaymentOrders.map(
          (entry) => entry.order.orderId,
        );
        markWaiterPaymentRequested(orderIds, "CASH");
        setWaiterRequestState({ orderId, mode: "CASH" });
      }
    },
    onError: () => {
      groupIdempotencyKeyRef.current = null;
    },
  });

  const waiterSettlementMutation = useMutation({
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
      const message = `Pay via Waiter Requested (${formattedTotal}) for ${orderNumbers || `#${order?.orderNumber ?? orderId}`} — Confirm Cash / UPI / Card at chair`;

      const payloadMessage = message.slice(0, 500);
      try {
        return await createCustomerServiceRequest(
          resolvedHotel,
          resolvedTable,
          {
            requestType: "BILL_SETTLEMENT",
            message: payloadMessage,
          },
          { qrToken: qrToken ?? undefined },
        );
      } catch (err) {
        if (isCustomerApiError(err) && err.status === 409) {
          return createCustomerServiceRequest(
            resolvedHotel,
            resolvedTable,
            {
              requestType: "WAITER_CALL",
              message: payloadMessage,
            },
            { qrToken: qrToken ?? undefined },
          );
        }
        throw err;
      }
    },
    onSuccess: () => {
      setPaymentSelection("CASH", "WAITER_PAY");
      markWaiterPaymentRequested(
        selectedPaymentOrders.map((entry) => entry.order.orderId),
        "WAITER",
      );
      setWaiterRequestState({ orderId, mode: "WAITER" });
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
    const normalizedServerMode = serverPaymentMode?.trim().toUpperCase();
    if (
      normalizedServerMode === "CASH" ||
      normalizedServerMode === "UPI" ||
      normalizedServerMode === "CARD"
    ) {
      setPaymentSelection(
        normalizedServerMode,
        normalizedServerMode === "CASH" ? "WAITER_PAY" : category,
      );
    }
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
    category,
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

  const activeSelfPayIntent =
    category === "SELF_PAY"
      ? paymentIntent && paymentIntent.method === method && !isIntentTerminalFailure
        ? {
            intentId: paymentIntent.intentId,
            method: paymentIntent.method,
            amountPaise: paymentIntent.amountPaise,
            status: paymentIntent.status,
            upiUri: paymentIntent.upiUri ?? null,
            paymentUrl: paymentIntent.paymentUrl ?? null,
            isGrouped: false,
            orderCount: 1,
          }
        : groupPaymentIntent &&
            groupPaymentIntent.method !== "CASH" &&
            groupPaymentIntent.method === method &&
            !["FAILED", "EXPIRED", "CANCELLED"].includes(
              groupPaymentIntent.status.toUpperCase(),
            )
          ? {
              intentId: groupPaymentIntent.intentId,
              method: groupPaymentIntent.method,
              amountPaise: groupPaymentIntent.amountPaise,
              status: groupPaymentIntent.status,
              upiUri: groupPaymentIntent.upiUrl ?? null,
              paymentUrl: groupPaymentIntent.paymentUrl ?? null,
              isGrouped: true,
              orderCount: groupPaymentIntent.orderIds.length,
            }
          : null
      : null;

  const isIntentOpenForMethod = Boolean(activeSelfPayIntent);

  const isPaymentBusy =
    intentMutation.isPending ||
    groupedIntentMutation.isPending ||
    waiterSettlementMutation.isPending;

  const ctaLabel = waiterSettlementMutation.isPending
    ? "Notifying Waiter..."
    : intentMutation.isPending || groupedIntentMutation.isPending
      ? "Starting Self Pay..."
      : category === "WAITER_PAY"
        ? isWaiterRequested
          ? "Check Payment Status"
          : "Request Waiter to Settle Bill"
        : isIntentOpenForMethod
          ? "Check Payment Status"
          : method === "UPI"
            ? "Pay via UPI"
            : "Pay via Card";

  const CtaIcon =
    category === "WAITER_PAY"
      ? isWaiterRequested
        ? RefreshCw
        : CashPayIcon
      : isIntentOpenForMethod
        ? RefreshCw
        : method === "UPI"
          ? UpiQrIcon
          : CardPaymentIcon;

  const selectedOrderNumbersText =
    selectedPaymentOrders.map((entry) => `#${entry.order.orderNumber}`).join(", ") ||
    `#${order?.orderNumber ?? orderId}`;

  const resetIntentMutation = intentMutation.reset;

  useEffect(() => {
    idempotencyKeysRef.current = {};
    resetIntentMutation();
  }, [orderId, resetIntentMutation]);

  const handleSelectCategory = (nextCategory: CustomerPaymentCategory) => {
    if (isPaymentBusy || nextCategory === category) return;
    if (nextCategory === "SELF_PAY" && order?.selfCheckoutEnabled === false) return;
    if (nextCategory === "WAITER_PAY" && order?.payAtCounterEnabled === false) return;
    setCategory(nextCategory);
    setCardValidationNudge(null);
    setUpiScanFeedback(null);
    intentMutation.reset();
    groupedIntentMutation.reset();
    waiterSettlementMutation.reset();
    if (nextCategory === "SELF_PAY" && method === "CASH") {
      setMethod("UPI");
    }
  };

  const handleSelectMethod = (nextMethod: CustomerPaymentMethod) => {
    if (
      category === "SELF_PAY" &&
      paymentIntent &&
      intentStatus === "PENDING" &&
      paymentIntent.method !== nextMethod
    ) {
      return;
    }
    setMethod(nextMethod);
    setCardValidationNudge(null);
    setUpiScanFeedback(null);
    intentMutation.reset();
    groupedIntentMutation.reset();
    waiterSettlementMutation.reset();
    setGroupPaymentIntentState(null);
    groupIdempotencyKeyRef.current = null;
    if (
      category === "WAITER_PAY" ||
      nextMethod === "CASH" ||
      (paymentIntent && paymentIntent.method !== nextMethod)
    ) {
      setPaymentIntentState(null);
    }
  };

  const handleConfirm = () => {
    if (
      isPaymentBusy ||
      selectedPaymentOrders.length === 0 ||
      hasMixedServedWithUnserved
    ) {
      return;
    }

    if (category === "WAITER_PAY") {
      if (isWaiterRequested) {
        void refetch();
        return;
      }
      waiterSettlementMutation.mutate();
      return;
    }

    const selfPayMethod: PublicPaymentIntentMethod =
      method === "CARD" ? "CARD" : "UPI";

    if (isIntentOpenForMethod) {
      void refetch();
      return;
    }

    if (selfPayMethod === "CARD") {
      const validationMessage = validateCardFormFields(selfPayCardForm);
      if (validationMessage) {
        setCardValidationNudge(validationMessage);
        return;
      }
    }
    setCardValidationNudge(null);

    if (selectedPaymentOrders.length > 1) {
      groupedIntentMutation.mutate(selfPayMethod);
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

    intentMutation.mutate(selfPayMethod);
  };

  const checkoutLinkHref =
    activeSelfPayIntent?.upiUri ?? activeSelfPayIntent?.paymentUrl ?? null;
  const isDevPlaceholderGateway = Boolean(
    checkoutLinkHref?.startsWith("https://checkout.test.invalid/"),
  );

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
              selectedCurrentOrderCancelled ||
              hasMixedServedWithUnserved
            }
            onClick={handleConfirm}
            className={`flex w-full cursor-pointer items-center justify-center gap-2 rounded-full px-4 py-3 text-[14px] font-semibold leading-[20px] transition-colors duration-100 disabled:cursor-not-allowed disabled:opacity-70 ${
              category === "WAITER_PAY"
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
                  : hasMixedServedWithUnserved
                    ? "Waiting for All Items to Be Served"
                    : ctaLabel}
            </span>
            {!isPaymentBusy &&
            !selectedCurrentOrderCancelled &&
            !hasMixedServedWithUnserved ? (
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

      {trackingToken && isError && !order ? (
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
              className="flex items-start gap-2.5 rounded-[12px] border border-[#F3D9A4] bg-[#FEF6E7] p-3.5 text-[#92400E]"
            >
              <XCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div>
                <h2 className="text-sm font-semibold">Order Cancelled</h2>
                <p className="mt-0.5 text-xs">
                  This order was cancelled and cannot be paid. Please speak with
                  your server or place a new order.
                </p>
              </div>
            </section>
          ) : null}

          {hasMixedServedWithUnserved ? (
            <section
              role="status"
              data-testid="payment-awaiting-served-banner"
              className="flex items-start gap-2.5 rounded-[12px] border border-[#F3D9A4] bg-[#FEF6E7] p-3.5 text-[#92400E]"
            >
              <AlertCircle
                className="mt-0.5 h-5 w-5 shrink-0"
                aria-hidden="true"
              />
              <div>
                <h2 className="text-sm font-semibold">
                  Additional Items Added to Your Chair
                </h2>
                <p className="mt-0.5 text-xs">
                  Your total includes newly added items that are not served yet.
                  Payment will unlock automatically once all items are served.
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
                sum +
                (entry.order.cgstPaise ?? Math.round(entry.order.taxPaise / 2)),
              0,
            )}
            sgstPaise={selectedPaymentOrders.reduce((sum, entry) => {
              const cgst =
                entry.order.cgstPaise ?? Math.round(entry.order.taxPaise / 2);
              return sum + (entry.order.sgstPaise ?? entry.order.taxPaise - cgst);
            }, 0)}
            taxPaise={selectedPaymentOrders.reduce(
              (sum, entry) => sum + entry.order.taxPaise,
              0,
            )}
            totalPaise={selectedTotalPaise}
            items={selectedPaymentOrders.flatMap((entry) =>
              entry.order.items.filter(
                (item) => item.kitchenStatus !== "CANCELLED",
              ),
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
              selectedCategory={category}
              selectedMethod={method}
              disabled={isPaymentBusy}
              selfCheckoutEnabled={order?.selfCheckoutEnabled !== false}
              payAtCounterEnabled={order?.payAtCounterEnabled !== false}
              onSelectCategory={handleSelectCategory}
              onSelect={handleSelectMethod}
            />

            {(category === "WAITER_PAY"
              ? waiterSettlementMutation.isError
              : intentMutation.isError || groupedIntentMutation.isError) ? (
              <div
                role="alert"
                data-testid="payment-intent-error"
                className="flex flex-col gap-2 rounded-[12px] border border-[#F3D9A4] bg-[#FEF6E7] px-3.5 py-3 text-xs text-[#92400E]"
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex min-w-0 items-start gap-2">
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span className="leading-relaxed">
                      {(() => {
                        const err =
                          category === "WAITER_PAY"
                            ? waiterSettlementMutation.error
                            : intentMutation.error ?? groupedIntentMutation.error;
                        if (category === "WAITER_PAY") {
                          if (isCustomerApiError(err) && err.status === 409) {
                            return `${err.message} You can use Self Pay (UPI / Card) right now or request waiter payment once all dishes are served.`;
                          }
                          if (err instanceof Error && err.message) {
                            return err.message;
                          }
                          return "Could not notify your waiter right now. Please tap Retry or call your waiter.";
                        }
                        if (isCustomerApiError(err)) {
                          return err.status === 401 ||
                            err.status === 404 ||
                            err.status === 501
                            ? "Online Self-Pay checkout is not enabled on this server yet. Switch to Pay via Waiter (Cash, UPI, or Card)."
                            : err.message;
                        }
                        if (err instanceof Error && err.message) {
                          return err.message;
                        }
                        return "Could not start Self Pay checkout. Please retry or switch to Pay via Waiter.";
                      })()}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (category === "WAITER_PAY") {
                        waiterSettlementMutation.mutate();
                      } else if (paymentCandidates.length > 1) {
                        groupedIntentMutation.mutate(
                          method === "CARD" ? "CARD" : "UPI",
                        );
                      } else {
                        intentMutation.mutate(
                          method === "CARD" ? "CARD" : "UPI",
                        );
                      }
                    }}
                    className="shrink-0 cursor-pointer font-semibold underline"
                  >
                    Retry
                  </button>
                </div>
                {category === "SELF_PAY" ? (
                  <button
                    type="button"
                    onClick={() => {
                      handleSelectCategory("WAITER_PAY");
                    }}
                    className="inline-flex cursor-pointer items-center justify-center gap-1.5 self-start rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-3 py-1 text-[11px] font-semibold text-[var(--urqr-text)]"
                  >
                    <CashTenderIcon
                      size={14}
                      strokeWidth={1.6}
                      className="text-[var(--urqr-primary)]"
                    />
                    <span>Switch to Pay via Waiter</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      handleSelectCategory("SELF_PAY");
                    }}
                    className="inline-flex cursor-pointer items-center justify-center gap-1.5 self-start rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-3 py-1 text-[11px] font-semibold text-[var(--urqr-text)]"
                  >
                    <UpiQrIcon
                      size={14}
                      strokeWidth={1.6}
                      className="text-[var(--urqr-primary)]"
                    />
                    <span>Try Self Pay (UPI / Card)</span>
                  </button>
                )}
              </div>
            ) : null}

            {category === "WAITER_PAY" && waiterLiveMode ? (
              <div
                role="status"
                aria-live="polite"
                data-testid="waiter-live-selection-panel"
                className={`flex flex-col gap-3.5 rounded-[14px] border p-4 shadow-xs ${
                  waiterLiveMode === "UPI"
                    ? "border-[#BFDBFE] bg-[#EFF6FF] text-[#1E3A8A]"
                    : waiterLiveMode === "CARD"
                      ? "border-[#DDD6FE] bg-[#F5F3FF] text-[#4C1D95]"
                      : "border-[#F3D9A4] bg-[#FEF6E7] text-[#7C4A0B]"
                }`}
              >
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white ${
                        waiterLiveMode === "UPI"
                          ? "bg-[#2563EB]"
                          : waiterLiveMode === "CARD"
                            ? "bg-[#6D28D9]"
                            : "bg-[#D97706]"
                      }`}
                    >
                      {waiterLiveMode === "UPI" ? (
                        <UpiQrIcon size={17} strokeWidth={1.8} />
                      ) : waiterLiveMode === "CARD" ? (
                        <CardPaymentIcon size={17} strokeWidth={1.8} />
                      ) : (
                        <CashTenderIcon size={17} strokeWidth={1.8} />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p
                        className={`text-xs sm:text-sm font-extrabold leading-tight ${
                          waiterLiveMode === "UPI"
                            ? "text-[#1E40AF]"
                            : waiterLiveMode === "CARD"
                              ? "text-[#5B21B6]"
                              : "text-[#92400E]"
                        }`}
                      >
                        {waiterLiveMode === "UPI"
                          ? "Waiter Selected UPI — Scan & Pay"
                          : waiterLiveMode === "CARD"
                            ? "Waiter Selected Card Payment"
                            : "Waiter Selected Cash Payment"}
                      </p>
                      <p className="text-[11px] font-medium opacity-85 truncate">
                        {displayTable} · {selectedOrderNumbersText}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border bg-white px-2.5 py-1 font-[var(--urqr-font-mono)] text-xs font-extrabold tabular-nums ${
                      waiterLiveMode === "UPI"
                        ? "border-[#BFDBFE] text-[#1D4ED8]"
                        : waiterLiveMode === "CARD"
                          ? "border-[#DDD6FE] text-[#5B21B6]"
                          : "border-[#F3D9A4] text-[#B45309]"
                    }`}
                  >
                    {formatINR(waiterLiveAmountPaise)}
                  </span>
                </div>

                {waiterLiveMode === "UPI" && waiterLiveUpiUri ? (
                  <div
                    data-testid="waiter-live-upi-qr-card"
                    className="flex flex-col items-center gap-3 rounded-[12px] border border-[#BFDBFE] bg-white p-4 text-center shadow-2xs"
                  >
                    <QRCodeSVG
                      value={waiterLiveUpiUri}
                      size={160}
                      level="M"
                      includeMargin
                      role="img"
                      aria-label={`Waiter UPI QR code for ${formatINR(waiterLiveAmountPaise)}`}
                    />
                    <div className="space-y-1">
                      <p className="font-[var(--urqr-font-mono)] text-sm font-extrabold text-[#1E40AF] tabular-nums">
                        {formatINR(waiterLiveAmountPaise)}
                      </p>
                      <p className="text-[11.5px] leading-snug text-[#475569]">
                        Scan this QR code with GPay, PhonePe, Paytm, or any UPI app to complete your payment.
                      </p>
                    </div>
                    <input
                      ref={upiScanInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      aria-label="Scan UPI QR with phone camera"
                      className="hidden"
                      onChange={() => {
                        setUpiScanFeedback(
                          "Camera capture received — or tap Open UPI App / scan the QR above directly in your UPI app.",
                        );
                      }}
                    />
                    <div className="flex w-full flex-col gap-2 sm:flex-row">
                      <a
                        href={waiterLiveUpiUri}
                        data-testid="waiter-live-upi-link"
                        className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-full bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#1D4ED8]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Open UPI App</span>
                      </a>
                      <button
                        type="button"
                        data-testid="waiter-live-upi-scan-btn"
                        onClick={() => {
                          setUpiScanFeedback(
                            "Opening camera scanner — if your browser blocks camera QR scanning, scan the QR above with GPay / PhonePe or tap Open UPI App.",
                          );
                          try {
                            upiScanInputRef.current?.click();
                          } catch {
                            // Non-camera test or restricted browser fallback already shown
                          }
                        }}
                        className="inline-flex min-h-[38px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-2 text-xs font-semibold text-[#1D4ED8] transition hover:bg-[#DBEAFE]"
                      >
                        <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Scan UPI QR</span>
                      </button>
                    </div>
                    {upiScanFeedback ? (
                      <p
                        role="status"
                        className="w-full rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 py-2 text-[11px] font-medium text-[#1E40AF]"
                      >
                        {upiScanFeedback}
                      </p>
                    ) : null}
                  </div>
                ) : waiterLiveMode === "CARD" ? (
                  <div
                    data-testid="waiter-live-card-panel"
                    className="flex flex-col gap-2.5 rounded-[12px] border border-[#DDD6FE] bg-white p-3.5 text-left text-xs text-[#3B2A1E]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[#DDD6FE] pb-2">
                      <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-[#5B21B6]">
                        <Loader2
                          className="h-3.5 w-3.5 shrink-0 animate-spin text-[#6D28D9]"
                          aria-hidden="true"
                        />
                        <span>Payment Processing by Card</span>
                      </span>
                      <span className="shrink-0 whitespace-nowrap rounded-md bg-[#F5F3FF] px-2 py-0.5 text-[10.5px] font-bold text-[#5B21B6]">
                        Waiting for Waiter
                      </span>
                    </div>
                    <p className="text-[11.5px] leading-relaxed text-[#4C1D95]">
                      Your waiter is processing your Card payment. Waiting for waiter verification &amp; confirmation...
                    </p>
                    <div className="flex items-start justify-between gap-2 border-t border-dashed border-[#DDD6FE] pt-2 text-[11px]">
                      <span className="min-w-0 break-words font-medium text-[#6B5A4D]">
                        {displayTable} · {selectedOrderNumbersText}
                      </span>
                      <span className="shrink-0 font-mono font-extrabold tabular-nums text-[#5B21B6]">
                        {formatINR(waiterLiveAmountPaise)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div
                    data-testid="waiter-live-cash-panel"
                    className="flex flex-col gap-2 rounded-[12px] border border-[#F3D9A4] bg-white p-3.5 text-left text-xs text-[#5C493A]"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-dashed border-[#F3D9A4] pb-2">
                      <span className="font-semibold text-[#92400E]">Cash Payment Selected</span>
                      <span className="font-mono font-extrabold tabular-nums text-[#B45309]">
                        {formatINR(waiterLiveAmountPaise)}
                      </span>
                    </div>
                    <p className="text-[11.5px] leading-relaxed text-[#7C4A0B]">
                      Please hand over{" "}
                      <strong className="font-mono">{formatINR(waiterLiveAmountPaise)}</strong>{" "}
                      in cash directly to your waiter at {displayTable}.
                    </p>
                  </div>
                )}

                <div
                  className={`flex items-center gap-2 border-t pt-2.5 text-[11px] font-semibold leading-snug ${
                    waiterLiveMode === "UPI"
                      ? "border-[#BFDBFE]/80 text-[#1E40AF]"
                      : waiterLiveMode === "CARD"
                        ? "border-[#DDD6FE]/80 text-[#5B21B6]"
                        : "border-[#F3D9A4]/80 text-[#92400E]"
                  }`}
                >
                  <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Confirmation and digital receipt will appear automatically once your waiter completes payment.
                  </span>
                </div>
              </div>
            ) : category === "WAITER_PAY" && isWaiterRequested ? (
              <div
                role="status"
                aria-live="polite"
                data-testid="cash-awaiting-waiter-panel"
                className="flex flex-col gap-3 rounded-[14px] border border-[#F3D9A4] bg-[#FEF6E7] p-4 text-left text-[#7C4A0B] shadow-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#D97706] text-white">
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <span className="block text-xs sm:text-sm font-extrabold leading-tight tracking-tight text-[#92400E]">
                        Request Sent to Waiter
                      </span>
                      <span className="block text-[11px] font-medium text-[#92400E]/85 truncate">
                        {displayTable} · {selectedOrderNumbersText}
                      </span>
                    </div>
                  </div>
                  <span className="ml-auto shrink-0 rounded-full border border-[#F3D9A4] bg-white px-2.5 py-1 font-[var(--urqr-font-mono)] text-xs font-extrabold tabular-nums text-[#B45309]">
                    {formatINR(selectedTotalPaise)}
                  </span>
                </div>
                <p className="text-xs sm:text-[13px] font-medium leading-relaxed text-[#7C4A0B]">
                  Your waiter has been notified and will attend your chair shortly. Your waiter will confirm whether you prefer Cash, UPI QR, or Card and update your bill here.
                </p>
                <div className="flex items-center gap-2 border-t border-[#F3D9A4]/80 pt-2.5 text-[11px] font-semibold leading-snug text-[#92400E]">
                  <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Waiting for waiter response... Confirmation and digital receipt will appear automatically once settled.
                  </span>
                </div>
              </div>
            ) : category === "WAITER_PAY" && !waiterSettlementMutation.isError ? (
              <div
                data-testid="waiter-pay-guidance-banner"
                className="flex flex-col gap-3 rounded-[12px] border border-[#E6DEC8] bg-[#FAF3E6] p-3.5 text-left text-xs text-[#5C493A]"
              >
                <div className="flex items-start gap-2.5">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#F3D9A4] bg-white text-[#B45309]">
                    <CashTenderIcon size={17} strokeWidth={1.7} />
                  </span>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-bold text-[#3B2A1E]">
                        Pay Directly to Your Waiter
                      </p>
                      <span className="shrink-0 font-[var(--urqr-font-mono)] text-xs font-extrabold tabular-nums text-[#92400E]">
                        {formatINR(selectedTotalPaise)}
                      </span>
                    </div>
                    <p className="text-[11.5px] leading-relaxed text-[#6B5A4D]">
                      Tap <span className="font-semibold text-[#3B2A1E]">Request Waiter to Settle Bill</span> below. Your waiter will confirm{" "}
                      <span className="font-semibold text-[#3B2A1E]">Cash, UPI, or Card</span>{" "}
                      with you face-to-face at{" "}
                      <span className="font-semibold text-[#3B2A1E]">{displayTable}</span>.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E6DEC8] pt-2.5 text-[10.5px] font-semibold text-[#7C4A0B]">
                  <span className="text-[#6B5A4D]">Waiter confirms in person:</span>
                  <div className="flex items-center gap-1.5">
                    {["Cash", "UPI", "Card"].map((mode) => (
                      <span
                        key={mode}
                        className="rounded-full border border-[#F3D9A4] bg-white px-2.5 py-0.5 text-[#92400E]"
                      >
                        {mode}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}

            {category === "SELF_PAY" &&
            method === "CARD" &&
            !activeSelfPayIntent ? (
              <div
                data-testid="self-pay-card-standard-details"
                className="flex flex-col gap-3 rounded-[14px] border border-[#DDD6FE] bg-[#F5F3FF]/65 p-4 text-xs text-[var(--urqr-text)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD6FE]/80 pb-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <CardPaymentIcon
                      size={18}
                      strokeWidth={1.7}
                      className="shrink-0 text-[#6D28D9]"
                    />
                    <span className="font-[var(--urqr-font-display)] text-sm font-bold text-[#4C1D95]">
                      Credit / Debit Card Details
                    </span>
                  </div>
                  <span
                    data-testid="self-pay-card-network-badge"
                    className="inline-flex items-center gap-1 rounded-full border border-[#DDD6FE] bg-white px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#5B21B6]"
                  >
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    {detectedCardNetwork === "Card"
                      ? "Visa · Mastercard · RuPay"
                      : `${detectedCardNetwork} · 3DS`}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2.5 rounded-[12px] border border-[#DDD6FE] bg-white p-3.5">
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="self-pay-card-holder"
                      className="text-[11px] font-semibold text-[#5B21B6]"
                    >
                      Cardholder Name
                    </label>
                    <input
                      id="self-pay-card-holder"
                      data-testid="self-pay-card-holder-input"
                      type="text"
                      autoComplete="off"
                      value={selfPayCardForm.holderName}
                      onChange={(e) => {
                        setCardValidationNudge(null);
                        setSelfPayCardForm((prev) => ({
                          ...prev,
                          holderName: e.target.value,
                        }));
                      }}
                      placeholder="Name on card"
                      className="h-10 w-full rounded-[10px] border border-[#DDD6FE] bg-[#FAF9FF] px-3 text-xs font-medium text-[#2B1F17] placeholder:text-[#8E829E] focus:border-[#6D28D9] focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="self-pay-card-number"
                        className="text-[11px] font-semibold text-[#5B21B6]"
                      >
                        Card Number
                      </label>
                      <span className="text-[10px] font-bold uppercase tracking-wide text-[#6D28D9]">
                        {detectedCardNetwork}
                      </span>
                    </div>
                    <input
                      id="self-pay-card-number"
                      data-testid="self-pay-card-number-input"
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={19}
                      value={selfPayCardForm.cardNumber}
                      onChange={(e) => {
                        setCardValidationNudge(null);
                        setSelfPayCardForm((prev) => ({
                          ...prev,
                          cardNumber: formatCardNumberGroups(e.target.value),
                        }));
                      }}
                      placeholder="0000 0000 0000 0000"
                      className="h-10 w-full rounded-[10px] border border-[#DDD6FE] bg-[#FAF9FF] px-3 font-[var(--urqr-font-mono)] text-xs font-semibold tracking-wider text-[#2B1F17] placeholder:text-[#8E829E] focus:border-[#6D28D9] focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor="self-pay-card-expiry"
                        className="text-[11px] font-semibold text-[#5B21B6]"
                      >
                        Expiry
                      </label>
                      <input
                        id="self-pay-card-expiry"
                        data-testid="self-pay-card-expiry-input"
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={5}
                        value={selfPayCardForm.expiry}
                        onChange={(e) => {
                          setCardValidationNudge(null);
                          setSelfPayCardForm((prev) => ({
                            ...prev,
                            expiry: formatCardExpiryInput(e.target.value),
                          }));
                        }}
                        placeholder="MM/YY"
                        className="h-10 w-full rounded-[10px] border border-[#DDD6FE] bg-[#FAF9FF] px-3 font-[var(--urqr-font-mono)] text-xs font-semibold text-[#2B1F17] placeholder:text-[#8E829E] focus:border-[#6D28D9] focus:outline-none"
                      />
                    </div>

                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor="self-pay-card-cvv"
                        className="text-[11px] font-semibold text-[#5B21B6]"
                      >
                        CVV / CVC
                      </label>
                      <input
                        id="self-pay-card-cvv"
                        data-testid="self-pay-card-cvv-input"
                        type="password"
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={4}
                        value={selfPayCardForm.cvv}
                        onChange={(e) => {
                          setCardValidationNudge(null);
                          setSelfPayCardForm((prev) => ({
                            ...prev,
                            cvv: sanitizeCardCvvInput(e.target.value),
                          }));
                        }}
                        placeholder="CVV"
                        className="h-10 w-full rounded-[10px] border border-[#DDD6FE] bg-[#FAF9FF] px-3 font-[var(--urqr-font-mono)] text-xs font-semibold tracking-widest text-[#2B1F17] placeholder:text-[#8E829E] focus:border-[#6D28D9] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {cardValidationNudge ? (
                  <p
                    role="status"
                    data-testid="card-validation-nudge"
                    className="flex items-start gap-2 rounded-[10px] border border-[#F3D9A4] bg-[#FEF6E7] px-3 py-2 text-[11.5px] font-medium text-[#92400E]"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{cardValidationNudge}</span>
                  </p>
                ) : null}

                <div className="flex items-center justify-between gap-2 rounded-[10px] border border-dashed border-[#DDD6FE] bg-white/85 px-3 py-2 text-[11px]">
                  <span className="font-medium text-[#5B21B6]">
                    Card Payable Total
                  </span>
                  <span className="font-mono text-sm font-extrabold tabular-nums text-[#5B21B6]">
                    {formatINR(selectedTotalPaise)}
                  </span>
                </div>

                <p className="text-[10.5px] leading-relaxed text-[#5B21B6]/85">
                  Card inputs remain strictly in-memory for 3D Secure checkout and are never stored on this device or sent unencrypted.
                </p>
              </div>
            ) : category === "SELF_PAY" &&
            !activeSelfPayIntent &&
            !intentMutation.isError &&
            !groupedIntentMutation.isError ? (
              <div
                data-testid="self-pay-guidance-banner"
                className="flex items-start gap-2.5 rounded-[12px] border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-3.5 py-3 text-xs text-[var(--urqr-text-secondary)]"
              >
                <UpiQrIcon
                  size={17}
                  strokeWidth={1.7}
                  className="mt-0.5 shrink-0 text-[var(--urqr-primary)]"
                />
                <div className="min-w-0 space-y-0.5 leading-relaxed">
                  <p className="font-bold text-[var(--urqr-text)]">
                    Self Pay via UPI QR / App
                  </p>
                  <p className="text-[11.5px]">
                    Generate a scannable UPI QR &amp; instant app link for{" "}
                    {formatINR(selectedTotalPaise)}. Your bill &amp; waiter screen
                    update automatically after payment.
                  </p>
                </div>
              </div>
            ) : null}

            {activeSelfPayIntent ? (
              <div
                data-testid={
                  activeSelfPayIntent.isGrouped
                    ? "group-payment-intent-panel"
                    : "payment-intent-panel"
                }
                className="flex flex-col gap-3 rounded-[14px] border border-[var(--urqr-success-border)] bg-[var(--urqr-success-bg)]/45 p-4 text-xs text-[var(--urqr-text)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <ShieldCheck
                      className="h-4 w-4 shrink-0 text-[var(--urqr-primary)]"
                      aria-hidden="true"
                    />
                    <span className="font-bold text-[var(--urqr-on-success-container)]">
                      {activeSelfPayIntent.method === "UPI"
                        ? activeSelfPayIntent.isGrouped
                          ? "Scan UPI QR · Combined Chair Bill"
                          : "Scan UPI QR or Pay via App"
                        : activeSelfPayIntent.isGrouped
                          ? "Self Pay Card · Combined Chair Bill"
                          : "Self Pay · Card Checkout"}
                    </span>
                  </div>
                  <span className="rounded-full bg-[var(--urqr-surface)] px-2.5 py-0.5 font-[var(--urqr-font-mono)] text-[10px] font-semibold text-[var(--urqr-primary-active)]">
                    {activeSelfPayIntent.intentId}
                  </span>
                </div>

                {activeSelfPayIntent.method === "UPI" && checkoutLinkHref ? (
                  <div
                    data-testid="self-pay-upi-qr-card"
                    className="flex flex-col items-center gap-2.5 rounded-[12px] border border-[var(--urqr-border)] bg-white p-4 text-center shadow-2xs"
                  >
                    <QRCodeSVG
                      value={checkoutLinkHref}
                      size={152}
                      level="M"
                      includeMargin
                      role="img"
                      aria-label={`UPI payment QR code for ${formatINR(activeSelfPayIntent.amountPaise)}`}
                    />
                    <div className="space-y-0.5">
                      <p className="font-[var(--urqr-font-mono)] text-sm font-extrabold text-[var(--urqr-primary-active)] tabular-nums">
                        {formatINR(activeSelfPayIntent.amountPaise)}
                      </p>
                      <p className="text-[11px] text-[var(--urqr-text-muted)]">
                        {activeSelfPayIntent.isGrouped
                          ? `Covers ${activeSelfPayIntent.orderCount} orders · Scan with any UPI app`
                          : "Scan with GPay, PhonePe, Paytm or any UPI app"}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div
                    data-testid="self-pay-card-details"
                    className="flex flex-col gap-2.5 rounded-[12px] border border-[var(--urqr-border)] bg-white p-3.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-dashed border-[var(--urqr-border)] pb-2">
                      <span className="font-semibold text-[var(--urqr-text-secondary)]">
                        Card Checkout Amount
                      </span>
                      <strong className="font-[var(--urqr-font-mono)] text-sm font-extrabold text-[var(--urqr-primary-active)] tabular-nums">
                        {formatINR(activeSelfPayIntent.amountPaise)}
                      </strong>
                    </div>
                    <div className="flex items-start justify-between gap-2 text-[11px] text-[var(--urqr-text-muted)]">
                      <span className="shrink-0">Merchant</span>
                      <span className="min-w-0 break-words text-right font-semibold text-[var(--urqr-text)]">
                        {order.hotelName || "Grand Horizon"}
                      </span>
                    </div>
                    <div className="flex items-start justify-between gap-2 text-[11px] text-[var(--urqr-text-muted)]">
                      <span className="shrink-0">Seat &amp; Order</span>
                      <span className="min-w-0 break-words text-right font-mono font-semibold text-[var(--urqr-text)]">
                        {displayTable} · {selectedOrderNumbersText}
                      </span>
                    </div>
                    <div className="flex items-start justify-between gap-2 text-[11px] text-[var(--urqr-text-muted)]">
                      <span className="shrink-0">Accepted Cards</span>
                      <span className="min-w-0 break-words text-right font-semibold text-[var(--urqr-text)]">
                        Visa · Mastercard · RuPay (Credit &amp; Debit)
                      </span>
                    </div>
                    <div className="flex items-start justify-between gap-2 text-[11px] text-[var(--urqr-text-muted)]">
                      <span className="shrink-0">Gateway Verification</span>
                      <span className="min-w-0 break-words text-right font-medium text-[var(--urqr-text)]">
                        Card No · MM/YY · CVV · 3DS OTP
                      </span>
                    </div>
                    <div className="flex items-start justify-between gap-2 text-[11px] text-[var(--urqr-text-muted)]">
                      <span className="shrink-0">Payment Status</span>
                      <span className="min-w-0 text-right font-mono font-bold text-[var(--urqr-primary)]">
                        {activeSelfPayIntent.status}
                      </span>
                    </div>
                  </div>
                )}

                {isDevPlaceholderGateway ? (
                  <p className="rounded-[10px] border border-[#F3D9A4] bg-[#FEF6E7] px-3 py-2 text-[11px] leading-relaxed text-[#92400E]">
                    Local dev gateway URL is active. Once captured by payment
                    webhook (or settled via Waiter), your bill updates
                    automatically.
                  </p>
                ) : null}

                {checkoutLinkHref && !isDevPlaceholderGateway ? (
                  <a
                    href={checkoutLinkHref}
                    target={
                      checkoutLinkHref.startsWith("http") ? "_blank" : undefined
                    }
                    rel={
                      checkoutLinkHref.startsWith("http")
                        ? "noopener noreferrer"
                        : undefined
                    }
                    data-testid={
                      activeSelfPayIntent.method === "UPI"
                        ? "upi-deeplink-anchor"
                        : "card-checkout-anchor"
                    }
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full bg-[var(--urqr-primary)] px-4 py-2 text-xs font-semibold text-[var(--urqr-on-primary)] transition hover:bg-[var(--urqr-primary-active)]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {activeSelfPayIntent.method === "UPI"
                        ? "Open UPI App"
                        : "Open Card Checkout"}
                    </span>
                  </a>
                ) : checkoutLinkHref ? (
                  <a
                    href={checkoutLinkHref}
                    data-testid={
                      activeSelfPayIntent.method === "UPI"
                        ? "upi-deeplink-anchor"
                        : "card-checkout-anchor"
                    }
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full bg-[var(--urqr-primary)] px-4 py-2 text-xs font-semibold text-[var(--urqr-on-primary)] transition hover:bg-[var(--urqr-primary-active)]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {activeSelfPayIntent.method === "UPI"
                        ? "Open UPI App"
                        : "Open Card Checkout"}
                    </span>
                  </a>
                ) : null}

                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--urqr-text-secondary)]">
                  <span>Bill updates automatically once confirmed</span>
                  <span className="font-mono font-semibold text-[var(--urqr-primary-active)]">
                    {activeSelfPayIntent.status}
                  </span>
                </div>

                <button
                  type="button"
                  data-testid="check-payment-status-btn"
                  onClick={() => void refetch()}
                  className="inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--urqr-text)] transition-colors hover:bg-[var(--urqr-surface-container)]"
                >
                  <RefreshCw
                    className="h-3.5 w-3.5 text-[var(--urqr-primary)]"
                    aria-hidden="true"
                  />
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
