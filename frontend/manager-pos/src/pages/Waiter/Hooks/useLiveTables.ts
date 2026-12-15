import { useQuery } from "@tanstack/react-query";

import { useAuthStore } from "../../../lib/authStore";
import { getLiveTables } from "../../../lib/tablesApi";
import { getFloorRealtimeQueryKeys } from "./useFloorRealtime";

export const LIVE_TABLES_POLL_INTERVAL_MS = 10_000;

export function useLiveTables(centrifugoStatus: "connected" | "connecting" | "disconnected") {
  const tenantId = useAuthStore((state) => state.tenantId);
  const accessToken = useAuthStore((state) => state.accessToken);
  const queryKey = getFloorRealtimeQueryKeys(tenantId).tablesLive;

  return useQuery({
    queryKey,
    enabled: Boolean(tenantId && accessToken),
    queryFn: ({ signal }) => getLiveTables(signal),
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnReconnect: "always",
    refetchOnWindowFocus: true,
    refetchInterval:
      centrifugoStatus === "disconnected"
        ? LIVE_TABLES_POLL_INTERVAL_MS
        : false,
    retry: 1,
  });
}
