
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "./apiClient";
import { useAuthStore } from "./authStore";

export interface HotelProfile {
  id: string;
  name: string;
  upiId?: string;
}

const DEFAULT_HOTEL_NAME = "Grand Horizon Hotel & Restaurant";

export function useHotelProfile() {
  const tenantId = useAuthStore((state) => state.tenantId);

  const query = useQuery({
    queryKey: ["hotelProfile", tenantId],
    queryFn: async () => {
      const res = await apiClient.get<HotelProfile>("/hotel");
      return res.data;
    },
    staleTime: 1000 * 60 * 30,
    enabled: !!tenantId && (typeof navigator === "undefined" || navigator.onLine),
  });

  return {
    ...query,
    hotelName: query.data?.name || DEFAULT_HOTEL_NAME,
    hotelUpiId: query.data?.upiId || "",
  };
}
