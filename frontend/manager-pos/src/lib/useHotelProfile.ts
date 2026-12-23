
import { useContext } from "react";
import { QueryClient, QueryClientContext, useQuery } from "@tanstack/react-query";
import { apiClient } from "./apiClient";
import { useAuthStore } from "./authStore";

const fallbackHotelQueryClient = new QueryClient();

export interface HotelProfile {
  id: string;
  name: string;
  upiId?: string;
  receiptDetails?: Record<string, unknown> | null;
}

function readDetailString(
  details: Record<string, unknown> | null | undefined,
  key: string,
): string {
  if (!details) return "";
  const raw = details[key];
  return typeof raw === "string" ? raw.trim() : "";
}

const DEFAULT_HOTEL_NAME = "Grand Horizon Hotel & Restaurant";

export function useHotelProfile() {
  const tenantId = useAuthStore((state) => state.tenantId);
  const existingClient = useContext(QueryClientContext);

  const query = useQuery(
    {
      queryKey: ["hotelProfile", tenantId],
      queryFn: async () => {
        const res = await apiClient.get<HotelProfile>("/hotel");
        return res.data;
      },
      staleTime: 1000 * 60 * 30,
      enabled: !!tenantId && (typeof navigator === "undefined" || navigator.onLine),
    },
    existingClient ?? fallbackHotelQueryClient,
  );

  return {
    ...query,
    hotelName: query.data?.name || DEFAULT_HOTEL_NAME,
    hotelUpiId: query.data?.upiId || "",
    hotelAddress: readDetailString(query.data?.receiptDetails, "address"),
    hotelPhone: readDetailString(query.data?.receiptDetails, "phone"),
    hotelGstin: readDetailString(query.data?.receiptDetails, "gstin"),
  };
}
