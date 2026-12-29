import { QueryClient } from "@tanstack/react-query";

export const adminQueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      staleTime: 15_000,
    },
  },
});

export function clearTenantScopedQueries(client: QueryClient = adminQueryClient): void {
  client.removeQueries({
    predicate: (query) =>
      Array.isArray(query.queryKey) &&
      query.queryKey[0] === "admin" &&
      query.queryKey[1] !== "platform" &&
      query.queryKey[1] !== "centrifugo",
  });
}

export const adminQueryKeys = {
  hotels: (search: string, status: string, page: number) =>
    ["admin", "platform", "hotels", search, status, page] as const,
  platformOverview: () => ["admin", "platform", "overview"] as const,
  platformHotelAnalytics: (hotelId: string) =>
    ["admin", "platform", "hotel-analytics", hotelId] as const,
  platformHotelMessages: (hotelId: string) =>
    ["admin", "platform", "messages", hotelId] as const,
  platformTelemetry: () => ["admin", "platform", "telemetry"] as const,
  platformAudit: (paramsKey: string) =>
    ["admin", "platform", "audit", paramsKey] as const,
  health: () => ["admin", "platform", "health"] as const,
  centrifugo: (role: string, hotelId: string | null) =>
    ["admin", "centrifugo", role, hotelId ?? "all"] as const,
  hotelProfile: (hotelId: string) => ["admin", "hotel", hotelId] as const,
  hotelSettings: (hotelId: string) =>
    ["admin", "hotel-settings", hotelId] as const,
  roles: (hotelId: string) => ["admin", "roles", hotelId] as const,
  users: (hotelId: string) => ["admin", "users", hotelId] as const,
  categories: (hotelId: string) => ["admin", "categories", hotelId] as const,
  menuItems: (hotelId: string) => ["admin", "menu-items", hotelId] as const,
  tables: (hotelId: string) => ["admin", "tables", hotelId] as const,
  hotelChairCode: (hotelId: string) =>
    ["admin", "hotel-chair-code", hotelId] as const,
  chairs: (hotelId: string) => ["admin", "chairs", hotelId] as const,
  qrBatch: (hotelId: string) => ["admin", "qr-batch", hotelId] as const,
  devices: (scope: string) => ["admin", "devices", scope] as const,
  dailySales: (hotelId: string, from: string, to = from) =>
    ["admin", "daily-sales", hotelId, from, to] as const,
  chainAnalytics: (hotelGroupId: string, from: string, to: string) =>
    ["admin", "chain-analytics", hotelGroupId, from, to] as const,
  orders: (hotelId: string, from = "", to = "") =>
    ["admin", "orders", hotelId, from, to] as const,
  kitchenOrders: (hotelId: string) =>
    ["admin", "kitchen-orders", hotelId] as const,
  kitchenStations: (hotelId: string, includeInactive = false) =>
    ["admin", "kitchen-stations", hotelId, includeInactive] as const,
  feedback: (hotelId: string) => ["admin", "feedback", hotelId] as const,
  audit: (hotelId: string, page: number, paramsKey = "") =>
    ["admin", "audit", hotelId, page, paramsKey] as const,
};
