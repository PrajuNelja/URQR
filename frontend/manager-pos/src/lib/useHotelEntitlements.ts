import { useContext } from "react";
import { QueryClient, QueryClientContext, useQuery } from "@tanstack/react-query";
import { apiClient } from "./apiClient";
import { useAuthStore } from "./authStore";

export type HotelModule =
  | "CUSTOMER_QR"
  | "WAITER_MOBILE"
  | "WAITER_TABLET"
  | "KITCHEN_KDS"
  | "MANAGER_POS";

export interface HotelEntitlements {
  hotelId: string;
  packageCode: string;
  packageName: string;
  packagePriceInr: number;
  enabledModules: HotelModule[];
}

const ALL_MODULES: HotelModule[] = [
  "CUSTOMER_QR",
  "WAITER_MOBILE",
  "WAITER_TABLET",
  "KITCHEN_KDS",
  "MANAGER_POS",
];

const fallbackQueryClient = new QueryClient();

export function useHotelEntitlements() {
  const token = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);
  const existingClient = useContext(QueryClientContext);

  const query = useQuery(
    {
      queryKey: ["hotelEntitlements", tenantId],
      queryFn: async () => {
        const res = await apiClient.get<HotelEntitlements>("/hotel/entitlements");
        return res.data;
      },
      staleTime: 30_000,
      refetchOnWindowFocus: true,
      retry: false,
      enabled:
        Boolean(token) &&
        Boolean(tenantId) &&
        (typeof navigator === "undefined" || navigator.onLine),
    },
    existingClient ?? fallbackQueryClient,
  );

  const enabledModules = query.data?.enabledModules ?? ALL_MODULES;
  const isEntitlementsLoading = Boolean(token && tenantId && query.isLoading);

  return {
    ...query,
    isEntitlementsLoading,
    packageCode: query.data?.packageCode ?? "ALL_IN_ONE_FLAGSHIP",
    packageName: query.data?.packageName ?? "All-In-One Flagship Suite",
    enabledModules,
    hasModule: (mod: HotelModule) => enabledModules.includes(mod),
  };
}
