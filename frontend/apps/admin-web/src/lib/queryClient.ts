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
  qrBatch: (hotelId: string) => ["admin", "qr-batch", hotelId] as const,
  devices: (scope: string) => ["admin", "devices", scope] as const,
  dailySales: (hotelId: string, date: string) =>
    ["admin", "daily-sales", hotelId, date] as const,
  orders: (hotelId: string, from = "", to = "") =>
    ["admin", "orders", hotelId, from, to] as const,
  kitchenOrders: (hotelId: string) =>
    ["admin", "kitchen-orders", hotelId] as const,
  feedback: (hotelId: string) => ["admin", "feedback", hotelId] as const,
  audit: (hotelId: string, page: number) =>
    ["admin", "audit", hotelId, page] as const,
};
