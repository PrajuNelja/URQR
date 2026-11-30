import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";

import { useAuthStore } from "../../../../lib/authStore";
import { useCentrifugoStore } from "../../../../lib/centrifugo/centrifugoStore";
import { DASHBOARD_QUERY_KEY } from "../../../../queryClient";
import type { BackendOrderStatus } from "../../Types/Orders";
import { getOrderById, getOrders } from "./ordersApi";

export interface UseOrdersListOptions {
  page: number;
  size: number;
  status?: BackendOrderStatus;
  from?: string;
  to?: string;
}

export function getOrdersListQueryKey(
  tenantId: string | null,
  options: UseOrdersListOptions,
) {
  return [
    ...DASHBOARD_QUERY_KEY,
    "orders",
    tenantId ?? "anonymous",
    options.page,
    options.size,
    options.status ?? "ALL",
    options.from ?? "",
    options.to ?? "",
  ] as const;
}

export function getOrderDetailQueryKey(
  tenantId: string | null,
  orderId: string | null,
) {
  return [
    ...DASHBOARD_QUERY_KEY,
    "order-detail",
    tenantId ?? "anonymous",
    orderId ?? "",
  ] as const;
}

export function shouldRetryOrderQuery(
  failureCount: number,
  error: unknown,
): boolean {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    if (status === 401 || status === 403 || status === 404) {
      return false;
    }
  }
  return failureCount < 2;
}

export function getOrdersErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    if (status === 401) {
      return "Session expired or unauthorized. Please sign in again.";
    }
    if (status !== undefined && status >= 500) {
      return "Server error while loading orders. Please retry.";
    }
    if (!error.response) {
      return "Network error while loading orders. Check your connection and retry.";
    }
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return "Unable to load orders.";
}

export function useOrdersList(options: UseOrdersListOptions) {
  const queryClient = useQueryClient();
  const tenantId = useAuthStore((state) => state.tenantId);
  const lastOrder = useCentrifugoStore((state) => state.lastOrder);
  const prevLastOrderRef = useRef(lastOrder);

  useEffect(() => {
    if (lastOrder && lastOrder !== prevLastOrderRef.current) {
      prevLastOrderRef.current = lastOrder;
      void queryClient.invalidateQueries({
        queryKey: [...DASHBOARD_QUERY_KEY, "orders", tenantId ?? "anonymous"],
      });
    }
  }, [lastOrder, queryClient, tenantId]);

  return useQuery({
    queryKey: getOrdersListQueryKey(tenantId, options),
    queryFn: ({ signal }) =>
      getOrders(
        {
          page: options.page,
          size: options.size,
          sort: "createdAt,desc",
          status: options.status,
          from: options.from,
          to: options.to,
        },
        signal,
      ),
    staleTime: 30 * 1000,
    refetchOnWindowFocus: false,
    retry: shouldRetryOrderQuery,
  });
}

export function useOrderDetail(orderId: string | null, enabled: boolean) {
  const tenantId = useAuthStore((state) => state.tenantId);

  return useQuery({
    queryKey: getOrderDetailQueryKey(tenantId, orderId),
    queryFn: ({ signal }) => getOrderById(orderId!, signal),
    enabled: enabled && Boolean(orderId),
    staleTime: 30 * 1000,
    refetchOnWindowFocus: false,
    retry: shouldRetryOrderQuery,
  });
}
