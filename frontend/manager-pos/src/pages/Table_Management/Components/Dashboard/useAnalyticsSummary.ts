import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";

import { useAuthStore } from "../../../../lib/authStore";
import { useCentrifugoStore } from "../../../../lib/centrifugo/centrifugoStore";
import { DASHBOARD_QUERY_KEY } from "../../../../queryClient";
import { getAnalyticsSummary } from "./analyticsSummary";

export const ANALYTICS_STALE_TIME_MS = 30 * 1000;
export const ANALYTICS_REFETCH_INTERVAL_MS = 30 * 1000;

export function getAnalyticsSummaryQueryKey(
  tenantId: string | null,
  from: string,
  to: string,
) {
  return [
    ...DASHBOARD_QUERY_KEY,
    "summary",
    tenantId ?? "anonymous",
    from,
    to,
  ] as const;
}

export function shouldRetryAnalyticsQuery(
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

export function getAnalyticsErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    if (status === 401) {
      return "Session expired or unauthorized. Please sign in again.";
    }
    if (status !== undefined && status >= 500) {
      return "Unable to load daily sales due to a server error. Please retry.";
    }
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return "Sales summary is unavailable.";
}

export function useAnalyticsSummary(from: string, to: string) {
  const queryClient = useQueryClient();
  const tenantId = useAuthStore((state) => state.tenantId);
  const lastOrder = useCentrifugoStore((state) => state.lastOrder);
  const prevLastOrderRef = useRef(lastOrder);

  // Invalidate the active hotel's analytics cache when the shared Centrifugo
  // order stream receives a new order event (without adding a second listener).
  useEffect(() => {
    if (lastOrder && lastOrder !== prevLastOrderRef.current) {
      prevLastOrderRef.current = lastOrder;
      void queryClient.invalidateQueries({
        queryKey: [...DASHBOARD_QUERY_KEY, "summary", tenantId ?? "anonymous"],
      });
    }
  }, [lastOrder, queryClient, tenantId]);

  return useQuery({
    queryKey: getAnalyticsSummaryQueryKey(tenantId, from, to),
    queryFn: ({ signal }) => getAnalyticsSummary(from, to, signal),
    enabled: Boolean(from || to),
    staleTime: ANALYTICS_STALE_TIME_MS,
    refetchInterval: ANALYTICS_REFETCH_INTERVAL_MS,
    refetchOnWindowFocus: false,
    retry: shouldRetryAnalyticsQuery,
  });
}
