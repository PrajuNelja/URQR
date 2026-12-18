import { useEffect, useMemo, useRef, useState } from "react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  fetchPublicOrder,
  isCustomerApiError,
  type PublicOrderTrackingExtended,
} from "./customerApi";
import { isOrderSettledPaid } from "./money";
import { subscribeToPublicOrder } from "./publicRealtimeClient";
import { customerQueryKeys } from "./queryClient";
import { useSessionStore } from "../stores/sessionStore";

export interface ActiveTableOrderEntry {
  order: PublicOrderTrackingExtended;
  trackingToken: string;
}

export interface UseActiveTableOrdersOptions {
  /**
   * When true, watches unsettled orders for direct waiter settlement (even if the
   * customer never visited PaymentPage) and automatically redirects to Payment Confirmed.
   */
  redirectOnSettlement?: boolean;
}

/**
 * Loads live state for unpaid, non-cancelled orders already placed at the current table/chair
 * during this customer session so returning to Cart or adding more rounds never hides them.
 */
export function useActiveTableOrders(
  hotelCode: string | null | undefined,
  tableCode: string | null | undefined,
  excludeOrderId?: string,
  options?: UseActiveTableOrdersOptions,
): {
  activeOrders: ActiveTableOrderEntry[];
  isLoading: boolean;
} {
  const redirectOnSettlement = Boolean(options?.redirectOnSettlement);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const orderHistory = useSessionStore((state) => state.orderHistory);
  const settledOrderIds = useSessionStore((state) => state.settledOrderIds);
  const recordSettledBillBatch = useSessionStore(
    (state) => state.recordSettledBillBatch,
  );
  const getPendingBillOrderIds = useSessionStore(
    (state) => state.getPendingBillOrderIds,
  );
  const redirectedBatchRef = useRef<string | null>(null);
  const [connectedByOrderId, setConnectedByOrderId] = useState<
    Record<string, boolean>
  >({});

  const candidates = useMemo(() => {
    const hCode = hotelCode?.trim();
    const tCode = tableCode?.trim();
    if (!hCode || !tCode) return [];

    return orderHistory.filter(
      (entry) =>
        entry.hotelCode === hCode &&
        entry.tableCode === tCode &&
        entry.orderId !== excludeOrderId &&
        !settledOrderIds.includes(entry.orderId),
    );
  }, [excludeOrderId, hotelCode, orderHistory, settledOrderIds, tableCode]);

  const candidatesKey = useMemo(
    () => candidates.map((entry) => `${entry.orderId}:${entry.trackingToken}`).join("|"),
    [candidates],
  );

  useEffect(() => {
    if (!candidatesKey) return;
    const entries = candidatesKey
      .split("|")
      .map((pair) => {
        const sepIdx = pair.indexOf(":");
        if (sepIdx <= 0) return null;
        return {
          orderId: pair.slice(0, sepIdx),
          trackingToken: pair.slice(sepIdx + 1),
        };
      })
      .filter((item): item is { orderId: string; trackingToken: string } =>
        Boolean(item?.orderId && item?.trackingToken),
      );

    const unsubscribers = entries.map(({ orderId, trackingToken }) =>
      subscribeToPublicOrder({
        orderId,
        trackingToken,
        onConnectionStateChange: (nextState) => {
          const isConnected = nextState === "connected";
          setConnectedByOrderId((prev) =>
            prev[orderId] === isConnected
              ? prev
              : { ...prev, [orderId]: isConnected },
          );
        },
        onStatusChange: (event) => {
          queryClient.setQueryData<PublicOrderTrackingExtended>(
            customerQueryKeys.order(orderId, trackingToken),
            (prev) =>
              prev
                ? {
                    ...prev,
                    ...(event.kitchenStatus ? { kitchenStatus: event.kitchenStatus } : {}),
                    ...(event.paymentStatus ? { paymentStatus: event.paymentStatus } : {}),
                    ...(event.paymentMode
                      ? { paymentMode: event.paymentMode, paymentMethod: event.paymentMode }
                      : {}),
                    ...(event.receiptNumber ? { receiptNumber: event.receiptNumber } : {}),
                    ...(event.settledBy ? { settledBy: event.settledBy } : {}),
                    ...(event.itemId && event.itemKitchenStatus
                      ? {
                          items: prev.items.map((item) =>
                            item.id === event.itemId
                              ? {
                                  ...item,
                                  kitchenStatus: event.itemKitchenStatus,
                                  kitchenUpdatedAt:
                                    event.updatedAt ?? item.kitchenUpdatedAt,
                                }
                              : item,
                          ),
                        }
                      : !event.itemId && event.kitchenStatus
                        ? {
                            items: prev.items.map((item) => {
                              const currentItemStatus =
                                item.kitchenStatus ?? prev.kitchenStatus;
                              if (currentItemStatus === "CANCELLED") {
                                return item;
                              }
                              if (
                                event.kitchenStatus === "CANCELLED" ||
                                event.kitchenStatus === "SERVED" ||
                                (event.kitchenStatus === "READY" &&
                                  (currentItemStatus === "QUEUED" ||
                                    currentItemStatus === "PREPARING")) ||
                                (event.kitchenStatus === "PREPARING" &&
                                  currentItemStatus === "QUEUED")
                              ) {
                                return {
                                  ...item,
                                  kitchenStatus: event.kitchenStatus,
                                  kitchenUpdatedAt:
                                    event.updatedAt ?? item.kitchenUpdatedAt,
                                };
                              }
                              return item;
                            }),
                          }
                        : {}),
                    kitchenUpdatedAt: event.updatedAt ?? prev.kitchenUpdatedAt,
                    updatedAt: event.updatedAt ?? prev.updatedAt,
                  }
                : prev,
          );
          if (
            event.paymentStatus?.toUpperCase() === "PAID" &&
            (!event.paymentMode || !event.receiptNumber)
          ) {
            void queryClient.invalidateQueries({
              queryKey: customerQueryKeys.order(orderId, trackingToken),
            });
          }
        },
      }),
    );

    return () => {
      for (const unsubscribe of unsubscribers) {
        unsubscribe();
      }
      setConnectedByOrderId({});
    };
  }, [candidatesKey, queryClient]);

  const fallbackPollMs = useMemo(() => {
    if (candidates.length === 0) return 10_000;
    return Math.min(25_000, Math.max(4_000, candidates.length * 4_000));
  }, [candidates.length]);

  const results = useQueries({
    queries: candidates.map((entry) => ({
      queryKey: customerQueryKeys.order(entry.orderId, entry.trackingToken),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        fetchPublicOrder(entry.orderId, entry.trackingToken, signal),
      enabled: Boolean(entry.orderId && entry.trackingToken),
      staleTime: 10_000,
      refetchOnMount: true,
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchInterval: (query: { state: { error?: unknown } }) => {
        const err = query.state.error;
        if (isCustomerApiError(err) && err.status === 429) {
          return 30_000;
        }
        return connectedByOrderId[entry.orderId] ? false : fallbackPollMs;
      },
    })),
  });

  const resolvedPaidBatch = useMemo(() => {
    if (!redirectOnSettlement || candidates.length === 0) return null;
    const allResolved = results.every(
      (result) => Boolean(result.data) || result.isError,
    );
    if (!allResolved) return null;

    const paidEntries: ActiveTableOrderEntry[] = [];
    const unpaidEntries: ActiveTableOrderEntry[] = [];
    for (let i = 0; i < candidates.length; i += 1) {
      const data = results[i]?.data;
      if (!data || data.kitchenStatus === "CANCELLED") continue;
      const entry = { order: data, trackingToken: candidates[i].trackingToken };
      if (isOrderSettledPaid(data)) {
        paidEntries.push(entry);
      } else {
        unpaidEntries.push(entry);
      }
    }
    if (paidEntries.length === 0 || unpaidEntries.length > 0) return null;
    return paidEntries;
  }, [candidates, redirectOnSettlement, results]);

  useEffect(() => {
    if (!resolvedPaidBatch || resolvedPaidBatch.length === 0) return;
    const primary = resolvedPaidBatch[0];
    const paidIds = resolvedPaidBatch.map((entry) => entry.order.orderId);
    const batchKey = paidIds.join(",");
    if (
      redirectedBatchRef.current === batchKey ||
      settledOrderIds.includes(primary.order.orderId)
    ) {
      return;
    }
    redirectedBatchRef.current = batchKey;
    recordSettledBillBatch(
      Array.from(
        new Set([...paidIds, ...getPendingBillOrderIds(primary.order.orderId)]),
      ),
    );
    void navigate({
      to: "/order/$orderId/confirmed",
      params: { orderId: primary.order.orderId },
      search: primary.trackingToken ? { token: primary.trackingToken } : {},
      replace: true,
    });
  }, [
    getPendingBillOrderIds,
    navigate,
    recordSettledBillBatch,
    resolvedPaidBatch,
    settledOrderIds,
  ]);

  const activeOrders = useMemo(() => {
    const list: ActiveTableOrderEntry[] = [];
    for (let i = 0; i < candidates.length; i += 1) {
      const data = results[i]?.data;
      if (!data) continue;
      if (data.kitchenStatus === "CANCELLED") continue;
      if (isOrderSettledPaid(data)) continue;
      list.push({
        order: data,
        trackingToken: candidates[i].trackingToken,
      });
    }
    return list;
  }, [candidates, results]);

  const isLoading = results.some((r) => r.isLoading);

  return { activeOrders, isLoading };
}
