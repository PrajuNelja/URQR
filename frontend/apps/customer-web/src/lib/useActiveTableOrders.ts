import { useEffect, useMemo, useRef, useState } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  fetchPublicChairActiveOrders,
  fetchPublicChairOrdersByOrder,
  fetchPublicOrder,
  isCustomerApiError,
  isMockApiEnabled,
  type ActiveChairOrderSummary,
  type PublicOrderTrackingExtended,
} from "./customerApi";
import { compareOrdersChronologically, isOrderSettledPaid } from "./money";
import { subscribeToPublicOrder } from "./publicRealtimeClient";
import { customerQueryKeys } from "./queryClient";
import { CHAIR_ROUTE_SENTINEL, useSessionStore } from "../stores/sessionStore";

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
  /** Verified order + trackingToken for discovering sibling chair rounds directly. */
  sourceOrder?: {
    orderId: string;
    trackingToken: string;
  } | null;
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
  cancelledOrderIds: string[];
  isChairOccupied: boolean;
  isLoading: boolean;
} {
  const redirectOnSettlement = Boolean(options?.redirectOnSettlement);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const activeOrder = useSessionStore((state) => state.activeOrder);
  const orderHistory = useSessionStore((state) => state.orderHistory);
  const settledOrderIds = useSessionStore((state) => state.settledOrderIds);
  const qrToken = useSessionStore((state) => state.qrToken);
  const setActiveOrder = useSessionStore((state) => state.setActiveOrder);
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
  const hasConnectedRealtime = useMemo(
    () => Object.values(connectedByOrderId).some(Boolean),
    [connectedByOrderId],
  );

  const isChairSession = hotelCode?.trim() === CHAIR_ROUTE_SENTINEL;
  const cleanChairCode = tableCode?.trim() ?? "";

  const fallbackSessionOrder =
    isChairSession &&
    cleanChairCode &&
    activeOrder &&
    activeOrder.hotelCode === CHAIR_ROUTE_SENTINEL &&
    activeOrder.tableCode === cleanChairCode &&
    activeOrder.orderId &&
    activeOrder.trackingToken
      ? {
          orderId: activeOrder.orderId,
          trackingToken: activeOrder.trackingToken,
        }
      : null;
  const sourceOrderId =
    options?.sourceOrder?.orderId?.trim() ||
    fallbackSessionOrder?.orderId ||
    "";
  const sourceTrackingToken =
    options?.sourceOrder?.trackingToken?.trim() ||
    fallbackSessionOrder?.trackingToken ||
    "";

  const { data: chairActiveOrders, error: chairActiveOrdersError } = useQuery({
    queryKey: ["public-chair-active-orders", cleanChairCode, qrToken ?? ""] as const,
    queryFn: ({ signal }) =>
      fetchPublicChairActiveOrders(cleanChairCode, signal, qrToken ?? undefined),
    enabled: Boolean(
      isChairSession &&
        cleanChairCode &&
        (isMockApiEnabled() || Boolean(qrToken?.trim() || useSessionStore.getState().getChairSessionToken(cleanChairCode))),
    ),
    staleTime: 7_000,
    refetchInterval: (query) => {
      if (isMockApiEnabled()) return false;
      const err = query.state.error;
      if (isCustomerApiError(err) && err.status === 429) {
        return 30_000;
      }
      return hasConnectedRealtime ? 25_000 : 8_000;
    },
    refetchOnWindowFocus: false,
    refetchOnReconnect: true,
    retry: false,
  });

  const { data: chairOrdersByToken } = useQuery({
    queryKey: [
      "public-order-chair-orders",
      sourceOrderId,
      sourceTrackingToken,
    ] as const,
    queryFn: ({ signal }) =>
      fetchPublicChairOrdersByOrder(sourceOrderId, sourceTrackingToken, signal),
    enabled: Boolean(
      isChairSession && sourceOrderId && sourceTrackingToken,
    ),
    staleTime: 7_000,
    refetchInterval: (query) => {
      if (isMockApiEnabled()) return false;
      const err = query.state.error;
      if (isCustomerApiError(err) && err.status === 429) {
        return 30_000;
      }
      return hasConnectedRealtime ? 25_000 : 8_000;
    },
    refetchOnWindowFocus: false,
    refetchOnReconnect: true,
    retry: false,
  });

  useEffect(() => {
    if (!isChairSession || !cleanChairCode) {
      return;
    }
    const mergedById = new Map<string, ActiveChairOrderSummary>();
    for (const entry of chairActiveOrders?.orders ?? []) {
      mergedById.set(entry.orderId, entry);
    }
    for (const entry of chairOrdersByToken?.orders ?? []) {
      const existing = mergedById.get(entry.orderId);
      if (!existing || (!existing.trackingToken && entry.trackingToken)) {
        mergedById.set(entry.orderId, entry);
      }
    }
    if (mergedById.size === 0) {
      return;
    }
    const storeState = useSessionStore.getState();
    // A split can reduce a previously shared bill to a single order. Only an
    // unpaid server snapshot can replace the batch saved for a future receipt.
    const snapshot = chairOrdersByToken ?? chairActiveOrders;
    const unpaidIds = snapshot?.orders
      .filter((entry) => entry.kitchenStatus !== "CANCELLED" && entry.paymentStatus !== "PAID")
      .map((entry) => entry.orderId) ?? [];
    if (unpaidIds.includes(sourceOrderId)) storeState.savePendingBillBatch(unpaidIds);
    const existingIds = new Set(
      storeState.orderHistory.map((entry) => entry.orderId),
    );
    const settledSet = new Set(storeState.settledOrderIds);
    const originalActiveOrder = storeState.activeOrder;
    const discovered = Array.from(mergedById.values()).filter(
      (entry) =>
        Boolean(entry.trackingToken?.trim()) &&
        entry.kitchenStatus !== "CANCELLED" &&
        !settledSet.has(entry.orderId) &&
        !existingIds.has(entry.orderId),
    );
    if (discovered.length === 0) return;

    for (const entry of discovered) {
      const token = entry.trackingToken?.trim();
      if (!token) continue;
      setActiveOrder({
        orderId: entry.orderId,
        orderNumber: entry.orderNumber,
        trackingToken: token,
        hotelCode: CHAIR_ROUTE_SENTINEL,
        tableCode: cleanChairCode,
        createdAt: entry.createdAt,
      });
    }
    if (originalActiveOrder) {
      setActiveOrder(originalActiveOrder);
    }
  }, [
    chairActiveOrders,
    chairOrdersByToken,
    cleanChairCode,
    isChairSession,
    sourceOrderId,
    setActiveOrder,
  ]);

  const candidates = useMemo(() => {
    const hCode = hotelCode?.trim();
    const tCode = tableCode?.trim();
    if (!hCode || !tCode) return [];

    if (isChairSession && (chairActiveOrders || chairOrdersByToken)) {
      const currentChairOrders = new Map<
        string,
        { orderId: string; trackingToken: string }
      >();
      const chairOrderSnapshot = chairOrdersByToken ?? chairActiveOrders;
      for (const entry of chairOrderSnapshot?.orders ?? []) {
        const trackingToken = entry.trackingToken?.trim();
        if (!trackingToken || entry.kitchenStatus === "CANCELLED") continue;
        currentChairOrders.set(entry.orderId, { orderId: entry.orderId, trackingToken });
      }
      return Array.from(currentChairOrders.values())
        .filter(
          (entry) =>
            entry.orderId !== excludeOrderId &&
            !settledOrderIds.includes(entry.orderId),
        );
    }

    return orderHistory.filter(
      (entry) =>
        entry.hotelCode === hCode &&
        entry.tableCode === tCode &&
        entry.orderId !== excludeOrderId &&
        !settledOrderIds.includes(entry.orderId),
    ).map((entry) => ({ orderId: entry.orderId, trackingToken: entry.trackingToken }));
  }, [
    chairActiveOrders,
    chairOrdersByToken,
    excludeOrderId,
    hotelCode,
    isChairSession,
    orderHistory,
    settledOrderIds,
    tableCode,
  ]);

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
            event.itemsUpdated ||
            (event.paymentStatus?.toUpperCase() === "PAID" &&
              (!event.paymentMode || !event.receiptNumber))
          ) {
            void queryClient.invalidateQueries({
              queryKey: customerQueryKeys.order(orderId, trackingToken),
            });
            if (event.itemsUpdated) {
              void queryClient.invalidateQueries({
                queryKey: ["public-chair-active-orders"],
              });
              void queryClient.invalidateQueries({
                queryKey: ["public-order-chair-orders"],
              });
            }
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
    if (candidates.length === 0) return 12_000;
    return Math.min(25_000, Math.max(6_000, candidates.length * 4_500));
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

  const { activeOrders, cancelledOrderIds } = useMemo(() => {
    const list: ActiveTableOrderEntry[] = [];
    const cancelled: string[] = [];
    for (let i = 0; i < candidates.length; i += 1) {
      const data = results[i]?.data;
      if (!data) continue;
      if (data.kitchenStatus === "CANCELLED") {
        cancelled.push(data.orderId);
        continue;
      }
      if (isOrderSettledPaid(data)) continue;
      list.push({
        order: data,
        trackingToken: candidates[i].trackingToken,
      });
    }
    list.sort((a, b) => compareOrdersChronologically(a.order, b.order));
    return { activeOrders: list, cancelledOrderIds: cancelled };
  }, [candidates, results]);

  const isChairOccupied =
    isCustomerApiError(chairActiveOrdersError) &&
    chairActiveOrdersError.code === "CONFLICT";
  const isLoading = results.some((r) => r.isLoading);

  return { activeOrders, cancelledOrderIds, isChairOccupied, isLoading };
}
