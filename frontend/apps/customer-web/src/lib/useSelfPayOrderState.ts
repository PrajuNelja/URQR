import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  fetchPublicOrder,
  isCustomerApiError,
  type PublicOrderTrackingExtended,
} from "./customerApi";
import { isOrderSettledPaid } from "./money";
import { subscribeToPublicOrder } from "./publicRealtimeClient";
import { customerQueryKeys } from "./queryClient";
import { clearPaymentFailure, clearSelfPayDraft } from "./selfPayContext";
import { useActiveTableOrders } from "./useActiveTableOrders";
import {
  CHAIR_ROUTE_SENTINEL,
  formatCustomerSeatLabel,
  useSessionStore,
} from "../stores/sessionStore";

export function useSelfPayOrderState(orderId: string, searchToken?: string) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const storedToken = useSessionStore((state) =>
    state.getTrackingTokenForOrder(orderId),
  );
  const hotelCode = useSessionStore((state) => state.hotelCode);
  const tableCode = useSessionStore((state) => state.tableCode);
  const qrToken = useSessionStore((state) => state.qrToken);
  const settledOrderIds = useSessionStore((state) => state.settledOrderIds);
  const getPendingBillOrderIds = useSessionStore(
    (state) => state.getPendingBillOrderIds,
  );
  const recordSettledBillBatch = useSessionStore(
    (state) => state.recordSettledBillBatch,
  );
  const setPaymentSelection = useSessionStore(
    (state) => state.setPaymentSelection,
  );

  const trackingToken = searchToken ?? storedToken ?? "";
  const settledRedirectRef = useRef<string | null>(null);

  const { data: order, isLoading, isError, error, refetch } = useQuery({
    queryKey: customerQueryKeys.order(orderId, trackingToken),
    queryFn: ({ signal }) => fetchPublicOrder(orderId, trackingToken, signal),
    enabled: Boolean(orderId && trackingToken),
    staleTime: 0,
    refetchInterval: (query) => {
      if (isCustomerApiError(query.state.error) && query.state.error.status === 429) {
        return 30_000;
      }
      return 4_000;
    },
  });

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

  const selectedPaymentOrders = [
    ...(order &&
    order.kitchenStatus !== "CANCELLED" &&
    !isCurrentOrderPaid
      ? [{ order, trackingToken }]
      : []),
    ...otherUnpaidOrders,
  ];

  const selectedOrderIds = selectedPaymentOrders.map((e) => e.order.orderId);
  const selectedTotalPaise = selectedPaymentOrders.reduce(
    (sum, entry) => sum + entry.order.totalPaise,
    0,
  );
  const selectedOrderNumbersText =
    selectedPaymentOrders.map((entry) => `#${entry.order.orderNumber}`).join(", ") ||
    `#${order?.orderNumber ?? orderId}`;

  const displayTable = formatCustomerSeatLabel({
    hotelCode,
    tableCode,
    chairCode: order?.chairCode,
    tableLabel: order?.tableLabel,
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

  const isOrderPaidFromServer = isOrderSettledPaid(order);
  const serverPaymentMode = order?.paymentMethod ?? order?.paymentMode;
  const selectedOrderIdsKey = selectedOrderIds.join(",");

  useEffect(() => {
    if (!isOrderPaidFromServer || settledRedirectRef.current === orderId) {
      return;
    }
    settledRedirectRef.current = orderId;
    const normalizedMode = serverPaymentMode?.trim().toUpperCase();
    if (
      normalizedMode === "CASH" ||
      normalizedMode === "UPI" ||
      normalizedMode === "CARD"
    ) {
      setPaymentSelection(
        normalizedMode,
        normalizedMode === "CASH" ? "WAITER_PAY" : "SELF_PAY",
      );
    }
    const batchIds = Array.from(
      new Set([
        orderId,
        ...getPendingBillOrderIds(orderId),
        ...selectedOrderIdsKey.split(",").filter(Boolean),
      ]),
    );
    recordSettledBillBatch(batchIds);
    clearSelfPayDraft(orderId);
    clearPaymentFailure(orderId);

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
    isOrderPaidFromServer,
    navigate,
    orderId,
    queryClient,
    recordSettledBillBatch,
    selectedOrderIdsKey,
    serverPaymentMode,
    setPaymentSelection,
    trackingToken,
  ]);

  return {
    order,
    trackingToken,
    hotelCode,
    tableCode,
    qrToken,
    isLoading,
    isError,
    error,
    refetch,
    selectedPaymentOrders,
    selectedOrderIds,
    selectedTotalPaise,
    selectedOrderNumbersText,
    displayTable,
  };
}
