import { apiClient } from "../../../../lib/apiClient";
import {
  ordersPageSchema,
  orderViewSchema,
  type BackendOrderStatus,
  type OrdersPage,
  type OrderView,
} from "../../Types/Orders";

export interface GetOrdersParams {
  page?: number;
  size?: number;
  sort?: string;
  status?: BackendOrderStatus;
  from?: string;
  to?: string;
}

/**
 * Fetches paginated persisted orders from `GET /api/v1/orders`.
 * Backend uses 0-indexed `page` and `size` (1..100, default 20).
 */
export async function getOrders(
  params: GetOrdersParams = {},
  signal?: AbortSignal,
): Promise<OrdersPage> {
  const queryParams: Record<string, string | number> = {
    page: params.page ?? 0,
    size: params.size ?? 10,
    sort: params.sort ?? "createdAt,desc",
  };

  if (params.status) {
    queryParams.status = params.status;
  }
  if (params.from) {
    queryParams.from = params.from;
  }
  if (params.to) {
    queryParams.to = params.to;
  }

  const response = await apiClient.get<unknown>("/orders", {
    params: queryParams,
    signal,
  });

  return ordersPageSchema.parse(response.data);
}

/**
 * Fetches full order details for a single order from `GET /api/v1/orders/{id}`.
 */
export async function getOrderById(
  orderId: string,
  signal?: AbortSignal,
): Promise<OrderView> {
  const response = await apiClient.get<unknown>(
    `/orders/${encodeURIComponent(orderId)}`,
    { signal },
  );

  return orderViewSchema.parse(response.data);
}
