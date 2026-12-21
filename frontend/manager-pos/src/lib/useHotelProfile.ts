
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "./apiClient";
import { useAuthStore } from "./authStore";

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

function isCookRole(role?: string | null): boolean {
  if (!role) return false;
  const normalized = role.trim().toUpperCase();
  return normalized === "COOK" || normalized === "ROLE_COOK";
}

export function useHotelProfile() {
  const tenantId = useAuthStore((state) => state.tenantId);
  const userRole = useAuthStore((state) => state.user?.role);
  const cookOnly = isCookRole(userRole);

  const query = useQuery({
    queryKey: ["hotelProfile", tenantId],
    queryFn: async () => {
      const res = await apiClient.get<HotelProfile>("/hotel");
      return res.data;
    },
    staleTime: 1000 * 60 * 30,
    enabled: !!tenantId && !cookOnly && (typeof navigator === "undefined" || navigator.onLine),
  });

  return {
    ...query,
    hotelName: query.data?.name || DEFAULT_HOTEL_NAME,
    hotelUpiId: query.data?.upiId || "",
    hotelAddress: readDetailString(query.data?.receiptDetails, "address"),
    hotelPhone: readDetailString(query.data?.receiptDetails, "phone"),
    hotelGstin: readDetailString(query.data?.receiptDetails, "gstin"),
  };
}
