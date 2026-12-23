import { useEffect, useRef } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import axios from "axios";

import { useAuthStore } from "../../../../lib/authStore";
import {
  useCentrifugoStore,
  type OrderCreatedEvent,
} from "../../../../lib/centrifugo/centrifugoStore";
import { DASHBOARD_QUERY_KEY } from "../../../../queryClient";
import type {
  BackendOrderStatus,
  OrderView,
  OrdersPage,
} from "../../Types/Orders";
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

/**
 * Optimistically settles matching cached orders (`OPEN / UNPAID` -> `COMPLETED / PAID`)
 * on real-time `order.paid` / `payment.recorded` Centrifugo events, then invalidates
 * dashboard queries so authoritative server state catches up seamlessly.
 */
export function applyOrderSettlementToCache(
  queryClient: QueryClient,
  tenantId: string | null,
  event: Pick<OrderCreatedEvent, "orderId" | "paymentMethod">,
): void {
  if (!event.orderId) return;
  const tenantKey = tenantId ?? "anonymous";
  const nextMethod: OrderView["paymentMethod"] | undefined =
    event.paymentMethod === "CASH" ||
    event.paymentMethod === "UPI" ||
    event.paymentMethod === "CARD"
      ? event.paymentMethod
      : undefined;

  queryClient.setQueriesData<OrdersPage>(
    { queryKey: [...DASHBOARD_QUERY_KEY, "orders", tenantKey] },
    (prev) => {
      if (!prev || !Array.isArray(prev.content)) return prev;
      let changed = false;
      const content = prev.content.map((row) => {
        if (row.id !== event.orderId) return row;
        changed = true;
        return {
          ...row,
          status: "COMPLETED" as const,
          paymentStatus: "PAID" as const,
          ...(nextMethod ? { paymentMethod: nextMethod } : {}),
        };
      });
      return changed ? { ...prev, content } : prev;
    },
  );

  queryClient.setQueryData<OrderView>(
    getOrderDetailQueryKey(tenantId, event.orderId),
    (prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        status: "COMPLETED",
        paymentStatus: "PAID",
        ...(nextMethod ? { paymentMethod: nextMethod } : {}),
      };
    },
  );

  void queryClient.invalidateQueries({
    queryKey: [...DASHBOARD_QUERY_KEY, "orders", tenantKey],
  });
  void queryClient.invalidateQueries({
    queryKey: [...DASHBOARD_QUERY_KEY, "summary", tenantKey],
  });
  void queryClient.invalidateQueries({
    queryKey: getOrderDetailQueryKey(tenantId, event.orderId),
  });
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
  const lastOrderPaid = useCentrifugoStore((state) => state.lastOrderPaid);
  const prevLastOrderRef = useRef(lastOrder);
  const prevLastOrderPaidRef = useRef(lastOrderPaid);

  useEffect(() => {
    if (lastOrder && lastOrder !== prevLastOrderRef.current) {
      prevLastOrderRef.current = lastOrder;
      if (
        lastOrder.eventType === "order.paid" ||
        lastOrder.eventType === "payment.recorded"
      ) {
        applyOrderSettlementToCache(queryClient, tenantId, lastOrder);
      } else {
        void queryClient.invalidateQueries({
          queryKey: [...DASHBOARD_QUERY_KEY, "orders", tenantId ?? "anonymous"],
        });
      }
    }
  }, [lastOrder, queryClient, tenantId]);

  useEffect(() => {
    if (lastOrderPaid && lastOrderPaid !== prevLastOrderPaidRef.current) {
      prevLastOrderPaidRef.current = lastOrderPaid;
      applyOrderSettlementToCache(queryClient, tenantId, lastOrderPaid);
    }
  }, [lastOrderPaid, queryClient, tenantId]);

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
    staleTime: 10 * 1000,
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
    retry: shouldRetryOrderQuery,
  });
}

export function useOrderDetail(orderId: string | null, enabled: boolean) {
  const queryClient = useQueryClient();
  const tenantId = useAuthStore((state) => state.tenantId);
  const lastOrderPaid = useCentrifugoStore((state) => state.lastOrderPaid);
  const prevPaidRef = useRef(lastOrderPaid);

  useEffect(() => {
    if (
      lastOrderPaid &&
      lastOrderPaid !== prevPaidRef.current &&
      orderId &&
      lastOrderPaid.orderId === orderId
    ) {
      prevPaidRef.current = lastOrderPaid;
      applyOrderSettlementToCache(queryClient, tenantId, lastOrderPaid);
    }
  }, [lastOrderPaid, orderId, queryClient, tenantId]);

  return useQuery({
    queryKey: getOrderDetailQueryKey(tenantId, orderId),
    queryFn: ({ signal }) => getOrderById(orderId!, signal),
    enabled: enabled && Boolean(orderId),
    staleTime: 10 * 1000,
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
    retry: shouldRetryOrderQuery,
  });
}
