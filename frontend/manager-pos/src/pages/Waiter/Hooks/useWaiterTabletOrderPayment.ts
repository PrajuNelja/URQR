import { useCallback, useEffect, useRef, useState, type SetStateAction } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import {
  recordGroupedPayment,
  recordPayment,
} from "../../Table_Management/Components/Billing/orderApi";
import { useNetworkStatus } from "../../Table_Management/Hooks/useNetworkStatus";
import { formatInr, type OrderView } from "../../Table_Management/Types/Orders";
import {
  WAITER_CUSTOMER_CALLS_KEY,
  WAITER_KITCHEN_TICKETS_KEY,
  WAITER_LIVE_TABLES_KEY,
  WAITER_TABLE_ORDERS_KEY,
  attendCustomerCall,
  extractWaiterApiErrorMessage,
  syncWaiterPaymentSelection,
} from "../Services/WaiterTabletApi";
import type {
  LiveTableStatusDto,
  PaymentSettlementMode,
  WaiterKitchenTicket,
} from "../Types/waiterTablet.types";

import { parseBillSettlementMode } from "../Services/WaiterTabletApiHelpers";
import {
  buildSanitizedCardPaymentRef,
  createEmptyWaiterCardDetails,
  validateWaiterCardDetails,
  type WaiterCardFormDetails,
} from "../Services/WaiterCardValidation";
import { buildIdempotencyKey, orderBalanceDue } from "./waiterTabletOrderHelpers";

export interface UseWaiterTabletOrderPaymentParams {
  table: LiveTableStatusDto | null;
  currentSessionKey: string | null;
  activeCallId?: string | null;
  activeCallRequestType?: "WAITER_CALL" | "BILL_SETTLEMENT" | null;
  activeCallMessage?: string | null;
  outstandingOrders: OrderView[];
  servedOutstandingOrders: OrderView[];
  allTableOrdersServed: boolean;
  orderIsServed: (order: OrderView) => boolean;
  setServedTicketHistory: React.Dispatch<
    React.SetStateAction<WaiterKitchenTicket[]>
  >;
  invalidateFloorQueries: () => Promise<void>;
  onClose: () => void;
  onPaymentSettled?: () => void;
  onVacateTable?: (tableCode: string) => void;
  onOrderSuccess?: (message: string) => void;
}

interface SessionPaymentState {
  sessionKey: string | null;
  showPaymentModal: boolean;
  paymentOrderIds: string[];
  paymentMode: PaymentSettlementMode;
  cashTendered: string;
  paymentRef: string;
  cardDetails: WaiterCardFormDetails;
  paymentError: string | null;
  liveUpiUri: string | null;
}

function createDefaultSessionPaymentState(
  sessionKey: string | null,
): SessionPaymentState {
  return {
    sessionKey,
    showPaymentModal: false,
    paymentOrderIds: [],
    paymentMode: "UPI",
    cashTendered: "",
    paymentRef: "",
    cardDetails: createEmptyWaiterCardDetails(),
    paymentError: null,
    liveUpiUri: null,
  };
}

function resolveStateAction<T>(action: SetStateAction<T>, prev: T): T {
  return typeof action === "function"
    ? (action as (previous: T) => T)(prev)
    : action;
}

export function useWaiterTabletOrderPayment({
  table,
  currentSessionKey,
  activeCallId,
  activeCallRequestType,
  activeCallMessage,
  outstandingOrders,
  servedOutstandingOrders,
  allTableOrdersServed,
  orderIsServed,
  setServedTicketHistory,
  invalidateFloorQueries,
  onPaymentSettled,
  onOrderSuccess,
}: UseWaiterTabletOrderPaymentParams) {
  const queryClient = useQueryClient();
  const isOnline = useNetworkStatus();
  const [sessionState, setSessionState] = useState<SessionPaymentState>(() =>
    createDefaultSessionPaymentState(currentSessionKey),
  );
  const payIdempotencyRef = useRef(
    new Map<string, { signature: string; key: string }>(),
  );

  useEffect(() => {
    payIdempotencyRef.current.clear();
  }, [currentSessionKey]);

  const resolvedState =
    sessionState.sessionKey === currentSessionKey
      ? sessionState
      : createDefaultSessionPaymentState(currentSessionKey);

  const {
    showPaymentModal,
    paymentOrderIds,
    paymentMode,
    cashTendered,
    paymentRef,
    cardDetails,
    paymentError,
    liveUpiUri,
  } = resolvedState;

  const updateSessionState = useCallback(
    (updater: (prev: SessionPaymentState) => SessionPaymentState) => {
      setSessionState((prev) => {
        const base =
          prev.sessionKey === currentSessionKey
            ? prev
            : createDefaultSessionPaymentState(currentSessionKey);
        return updater(base);
      });
    },
    [currentSessionKey],
  );

  const broadcastSelection = useCallback(
    (orderIds: string[], mode: PaymentSettlementMode | "NONE") => {
      if (!isOnline || (typeof navigator !== "undefined" && !navigator.onLine)) {
        return;
      }
      const targetIds = orderIds.filter(Boolean);
      if (targetIds.length === 0) return;
      void syncWaiterPaymentSelection(targetIds, mode).then((result) => {
        if (mode === "UPI" && result?.upiUri) {
          updateSessionState((prev) =>
            prev.paymentMode === "UPI" && prev.showPaymentModal
              ? { ...prev, liveUpiUri: result.upiUri }
              : prev,
          );
        }
      });
    },
    [isOnline, updateSessionState],
  );

  const setShowPaymentModal = useCallback(
    (action: SetStateAction<boolean>) => {
      updateSessionState((prev) => {
        const nextOpen = resolveStateAction(action, prev.showPaymentModal);
        if (!nextOpen && prev.paymentOrderIds.length > 0) {
          broadcastSelection(prev.paymentOrderIds, "NONE");
        }
        return {
          ...prev,
          showPaymentModal: nextOpen,
          ...(nextOpen ? {} : { liveUpiUri: null }),
        };
      });
    },
    [broadcastSelection, updateSessionState],
  );

  const setPaymentOrderIds = useCallback(
    (action: SetStateAction<string[]>) => {
      updateSessionState((prev) => ({
        ...prev,
        paymentOrderIds: resolveStateAction(action, prev.paymentOrderIds),
      }));
    },
    [updateSessionState],
  );

  const setPaymentMode = useCallback(
    (action: SetStateAction<PaymentSettlementMode>) => {
      updateSessionState((prev) => {
        const nextMode = resolveStateAction(action, prev.paymentMode);
        if (prev.showPaymentModal && prev.paymentOrderIds.length > 0) {
          broadcastSelection(prev.paymentOrderIds, nextMode);
        }
        return {
          ...prev,
          paymentMode: nextMode,
          ...(nextMode === "UPI" ? {} : { liveUpiUri: null }),
        };
      });
    },
    [broadcastSelection, updateSessionState],
  );

  const setCashTendered = useCallback(
    (action: SetStateAction<string>) => {
      updateSessionState((prev) => ({
        ...prev,
        cashTendered: resolveStateAction(action, prev.cashTendered),
      }));
    },
    [updateSessionState],
  );

  const setPaymentRef = useCallback(
    (action: SetStateAction<string>) => {
      updateSessionState((prev) => ({
        ...prev,
        paymentRef: resolveStateAction(action, prev.paymentRef),
      }));
    },
    [updateSessionState],
  );

  const setCardDetails = useCallback(
    (action: SetStateAction<WaiterCardFormDetails>) => {
      updateSessionState((prev) => ({
        ...prev,
        cardDetails: resolveStateAction(action, prev.cardDetails),
      }));
    },
    [updateSessionState],
  );

  const setPaymentError = useCallback(
    (action: SetStateAction<string | null>) => {
      updateSessionState((prev) => ({
        ...prev,
        paymentError: resolveStateAction(action, prev.paymentError),
      }));
    },
    [updateSessionState],
  );

  const paymentOrders = outstandingOrders.filter((order) =>
    paymentOrderIds.includes(order.id),
  );
  const paymentTotal = Number(
    paymentOrders
      .reduce((total, order) => total + orderBalanceDue(order), 0)
      .toFixed(2),
  );
  const paymentSubtotal = Number(
    paymentOrders
      .reduce((total, order) => total + order.subtotal, 0)
      .toFixed(2),
  );
  const paymentDiscountTotal = Number(
    paymentOrders
      .reduce((total, order) => total + (order.discountTotal ?? 0), 0)
      .toFixed(2),
  );
  const paymentTaxTotal = Number(
    paymentOrders
      .reduce((total, order) => total + order.taxTotal, 0)
      .toFixed(2),
  );
  const paymentPaidTotal = Number(
    paymentOrders
      .reduce((total, order) => total + (order.paidAmount ?? 0), 0)
      .toFixed(2),
  );

  const openCompleteTablePayment = useCallback(
    (preferredMode?: PaymentSettlementMode, separateOrderId?: string) => {
      if (!allTableOrdersServed) return;
      const targets = separateOrderId
        ? servedOutstandingOrders.filter(order => order.id === separateOrderId)
        : servedOutstandingOrders;
      if (!targets.length) return;
      const targetOrderIds = targets.map((order) => order.id);
      const dueTotal = targets.reduce(
        (total, order) => total + orderBalanceDue(order),
        0,
      );
      const resolvedMode =
        preferredMode ??
        (activeCallRequestType === "BILL_SETTLEMENT"
          ? parseBillSettlementMode(activeCallMessage) ?? undefined
          : undefined);

      const nextMode = resolvedMode ?? paymentMode;
      setPaymentOrderIds(targetOrderIds);
      setPaymentError(null);
      setCashTendered(nextMode === "CASH" ? String(dueTotal) : "");
      setPaymentRef("");
      setCardDetails(createEmptyWaiterCardDetails());
      if (resolvedMode) {
        setPaymentMode(resolvedMode);
      }
      setShowPaymentModal(true);
      broadcastSelection(targetOrderIds, nextMode);
    },
    [
      activeCallMessage,
      activeCallRequestType,
      allTableOrdersServed,
      broadcastSelection,
      paymentMode,
      servedOutstandingOrders,
      setCardDetails,
      setCashTendered,
      setPaymentError,
      setPaymentMode,
      setPaymentOrderIds,
      setPaymentRef,
      setShowPaymentModal,
    ],
  );

  const recordPaymentMutation = useMutation({
    mutationFn: async () => {
      if (!isOnline || (typeof navigator !== "undefined" && !navigator.onLine)) {
        throw new Error("Offline — payments cannot be processed until back online.");
      }
      const orders = paymentOrders;
      if (!table || orders.length === 0) {
        throw new Error("Select at least one unpaid order for payment.");
      }
      if (orders.some((order) => !orderIsServed(order))) {
        throw new Error("Every item must be served before payment.");
      }
      const dueTotal = orders.reduce(
        (total, order) => total + orderBalanceDue(order),
        0,
      );
      if (paymentMode === "CASH" && Number(cashTendered) < dueTotal) {
        throw new Error("Cash tendered is less than the amount due.");
      }
      let trimmedRef: string | undefined;
      if (paymentMode === "CARD") {
        const cardError = validateWaiterCardDetails(cardDetails);
        if (cardError) {
          throw new Error(cardError);
        }
        trimmedRef = buildSanitizedCardPaymentRef(cardDetails);
      } else {
        const cleaned = paymentRef.trim().replace(/[^A-Za-z0-9_-]/g, "");
        trimmedRef = cleaned || undefined;
      }
      const settlements: Array<{
        orderId: string;
        orderNumber: string;
        amount: number;
      }> = [];
      if (orders.length > 1) {
        await recordGroupedPayment(
          orders.map((order) => order.id),
          paymentMode,
          trimmedRef,
        );
        settlements.push(
          ...orders.map((order) => ({
            orderId: order.id,
            orderNumber: order.orderNumber,
            amount: orderBalanceDue(order),
          })),
        );
      } else {
        const order = orders[0];
        const due = orderBalanceDue(order);
        const signature = `pay:${order.id}:${paymentMode}:${due}:${trimmedRef ?? ""}`;
        const cached = payIdempotencyRef.current.get(order.id);
        const idempotency =
          cached?.signature === signature
            ? cached
            : {
                signature,
                key: buildIdempotencyKey(`waiter-pay-${table.tableCode}`),
              };
        payIdempotencyRef.current.set(order.id, idempotency);
        await recordPayment(order.id, paymentMode, idempotency.key, due, trimmedRef);
        settlements.push({
          orderId: order.id,
          orderNumber: order.orderNumber,
          amount: due,
        });
      }
      if (
        activeCallId &&
        (activeCallRequestType === "BILL_SETTLEMENT" ||
          (activeCallMessage &&
            /\b(Pay via Waiter|Settlement Requested)\b/i.test(activeCallMessage)))
      ) {
        try {
          await attendCustomerCall(activeCallId);
        } catch {
          // Non-blocking if the call was already attended
        }
      }
      return { settlements, amount: dueTotal };
    },
    onSuccess: async (settlement) => {
      const settledOrderIds = new Set(
        settlement.settlements.map((o) => o.orderId),
      );
      const settledOrderNumbers = new Set(
        settlement.settlements.map((o) => o.orderNumber),
      );
      for (const order of settlement.settlements) {
        payIdempotencyRef.current.delete(order.orderId);
      }
      setPaymentError(null);
      setShowPaymentModal(false);
      setPaymentOrderIds([]);
      setCashTendered("");
      setPaymentRef("");
      setCardDetails(createEmptyWaiterCardDetails());
      const settledLastOutstandingOrder = outstandingOrders.every((order) =>
        settledOrderIds.has(order.id),
      );
      if (table) {
        const normalizedTableCode = table.tableCode.trim().toLocaleLowerCase();
        setServedTicketHistory((current) =>
          current.filter((ticket) => {
            const belongsToPaidOrder =
              settledOrderIds.has(ticket.orderId ?? ticket.id) ||
              settledOrderNumbers.has(ticket.orderNumber);
            const ticketTableCode = (
              ticket.chairCode ??
              ticket.tableCode ??
              ticket.tableNumber
            )
              ?.trim()
              .toLocaleLowerCase();
            return (
              !belongsToPaidOrder &&
              (!settledLastOutstandingOrder ||
                ticketTableCode !== normalizedTableCode)
            );
          }),
        );
        queryClient.setQueryData<OrderView[]>(
          [...WAITER_TABLE_ORDERS_KEY, table.tableCode],
          (current) =>
            current?.map((order) =>
              settledOrderIds.has(order.id)
                ? {
                    ...order,
                    paymentStatus: "PAID",
                    paidAmount: order.grandTotal,
                    balanceDue: 0,
                  }
                : order,
            ),
        );
        queryClient.setQueriesData<WaiterKitchenTicket[]>(
          { queryKey: WAITER_KITCHEN_TICKETS_KEY },
          (current) =>
            current?.filter(
              (ticket) =>
                !settledOrderIds.has(ticket.orderId ?? ticket.id) &&
                (ticket.orderNumber === undefined ||
                  !settledOrderNumbers.has(ticket.orderNumber)),
            ),
        );
        if (settledLastOutstandingOrder) {
          queryClient.setQueriesData<LiveTableStatusDto[]>(
            { queryKey: WAITER_LIVE_TABLES_KEY },
            (current) =>
              current?.map((entry) =>
                entry.tableCode.trim().toLocaleLowerCase() === normalizedTableCode
                  ? {
                      ...entry,
                      floorState: "VACATE_PENDING",
                      paymentStatus: "PAID",
                      balanceDue: 0,
                    }
                  : entry,
              ),
          );
        }
      }
      onPaymentSettled?.();
      if (
        activeCallId &&
        (activeCallRequestType === "BILL_SETTLEMENT" ||
          (activeCallMessage &&
            /\b(Pay via Waiter|Settlement Requested)\b/i.test(activeCallMessage)))
      ) {
        await queryClient.invalidateQueries({
          queryKey: WAITER_CUSTOMER_CALLS_KEY,
        });
      }
      const settledOrderDescription = settlement.settlements
        .map((order) => `#${order.orderNumber}`)
        .join(", ");
      onOrderSuccess?.(
        settlement.settlements.length > 1
          ? `Combined bill settled (${formatInr(settlement.amount)}) via ${paymentMode} (${settlement.settlements.length} orders: ${settledOrderDescription}).`
          : `Payment received (${formatInr(settlement.amount)}) via ${paymentMode} for order ${settledOrderDescription}.`,
      );
      await invalidateFloorQueries();
    },
    onError: (err) => {
      const message = extractWaiterApiErrorMessage(
        err,
        "Failed to record payment settlement.",
      );
      const status =
        typeof err === "object" && err !== null && "response" in err
          ? (err as { response?: { status?: number } }).response?.status
          : undefined;
      setPaymentError(
        status === 403 ||
          message.toLocaleLowerCase().includes("permission") ||
          message.toLocaleLowerCase().includes("not allowed")
          ? "The payment request was denied for this waiter account."
          : message,
      );
      void invalidateFloorQueries();
    },
  });

  return {
    showPaymentModal,
    setShowPaymentModal,
    setPaymentOrderIds,
    paymentMode,
    setPaymentMode,
    cashTendered,
    setCashTendered,
    paymentRef,
    setPaymentRef,
    cardDetails,
    setCardDetails,
    paymentError,
    setPaymentError,
    paymentOrders,
    paymentTotal,
    paymentSubtotal,
    paymentDiscountTotal,
    paymentTaxTotal,
    paymentPaidTotal,
    openCompleteTablePayment,
    recordPaymentMutation,
    liveUpiUri,
  };
}
