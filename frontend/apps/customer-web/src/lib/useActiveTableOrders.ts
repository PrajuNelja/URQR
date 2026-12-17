import { useMemo } from "react";
import { useQueries } from "@tanstack/react-query";
import {
  fetchPublicOrder,
  type PublicOrderTrackingExtended,
} from "./customerApi";
import { customerQueryKeys } from "./queryClient";
import { useSessionStore } from "../stores/sessionStore";

export interface ActiveTableOrderEntry {
  order: PublicOrderTrackingExtended;
  trackingToken: string;
}

/**
 * Loads live state for unpaid, non-cancelled orders already placed at the current table
 * during this customer session so returning to Cart or adding more rounds never hides them.
 */
export function useActiveTableOrders(
  hotelCode: string | null | undefined,
  tableCode: string | null | undefined,
  excludeOrderId?: string,
): {
  activeOrders: ActiveTableOrderEntry[];
  isLoading: boolean;
} {
  const orderHistory = useSessionStore((state) => state.orderHistory);
  const settledOrderIds = useSessionStore((state) => state.settledOrderIds);
  const cashSubmittedOrderIds = useSessionStore((state) => state.cashSubmittedOrderIds);

  const candidates = useMemo(() => {
    const hCode = hotelCode?.trim();
    const tCode = tableCode?.trim();
    if (!hCode || !tCode) return [];

    return orderHistory.filter(
      (entry) =>
        entry.hotelCode === hCode &&
        entry.tableCode === tCode &&
        entry.orderId !== excludeOrderId &&
        !settledOrderIds.includes(entry.orderId) &&
        !cashSubmittedOrderIds.includes(entry.orderId),
    );
  }, [cashSubmittedOrderIds, excludeOrderId, hotelCode, orderHistory, settledOrderIds, tableCode]);

  const results = useQueries({
    queries: candidates.map((entry) => ({
      queryKey: customerQueryKeys.order(entry.orderId, entry.trackingToken),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        fetchPublicOrder(entry.orderId, entry.trackingToken, signal),
      enabled: Boolean(entry.orderId && entry.trackingToken),
      staleTime: 10000,
    })),
  });

  const activeOrders = useMemo(() => {
    const list: ActiveTableOrderEntry[] = [];
    for (let i = 0; i < candidates.length; i += 1) {
      const data = results[i]?.data;
      if (!data) continue;
      if (data.kitchenStatus === "CANCELLED") continue;
      if (data.paymentStatus?.toUpperCase() === "PAID") continue;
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
