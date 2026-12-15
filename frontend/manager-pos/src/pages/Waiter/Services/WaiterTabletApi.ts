import axios from "axios";
import { z } from "zod";
import type { KitchenStatus } from "@urqr/types";

import { apiClient } from "../../../lib/apiClient";
import { getTables, type DiningTable } from "../../../lib/tablesApi";
import { getOrders } from "../../Table_Management/Components/Dashboard/ordersApi";
import {
  orderViewSchema,
  type OrderView,
} from "../../Table_Management/Types/Orders";
import {
  extractWaiterApiErrorMessage,
  mergeOrderLineItems,
} from "./WaiterTabletApiHelpers";
import type {
  CreateWaiterOrderPayload,
  CustomerCallResponse,
  FloorState,
  LiveTableLineSummary,
  LiveTableStatusDto,
  WaiterKitchenTicket,
  WaiterMenuItem,
  WaiterOrderLineInput,
} from "../Types/waiterTablet.types";
import {
  AppendWaiterOrderItemsPayloadSchema,
  CreateWaiterOrderPayloadSchema,
  CustomerCallResponseSchema,
  FLOOR_STATES,
  FloorStateSchema,
  LiveTableLineSummarySchema,
  LiveTableStatusListSchema,
  LiveTableStatusRawSchema,
  LiveTableStatusSchema,
  MarkServedRequestSchema,
  WAITER_CUSTOMER_CALLS_KEY,
  WAITER_KITCHEN_TICKETS_KEY,
  WAITER_LIVE_TABLES_KEY,
  WAITER_MENU_ITEMS_KEY,
  WAITER_ORDER_DETAIL_KEY,
  WAITER_READY_TICKETS_KEY,
  WAITER_TABLE_ORDERS_KEY,
  WaiterKitchenTicketListSchema,
  WaiterKitchenTicketSchema,
  WaiterMenuItemListSchema,
  WaiterMenuItemSchema,
  WaiterOrderLineInputSchema,
  getReadyKitchenItems,
} from "./WaiterTabletApiSchemas";

export type {
  CreateWaiterOrderPayload,
  CustomerCallResponse,
  FloorState,
  LiveTableLineSummary,
  LiveTableStatusDto,
  WaiterKitchenTicket,
  WaiterMenuItem,
  WaiterOrderLineInput,
};

export {
  AppendWaiterOrderItemsPayloadSchema,
  CreateWaiterOrderPayloadSchema,
  CustomerCallResponseSchema,
  FLOOR_STATES,
  FloorStateSchema,
  LiveTableLineSummarySchema,
  LiveTableStatusListSchema,
  LiveTableStatusRawSchema,
  LiveTableStatusSchema,
  WAITER_CUSTOMER_CALLS_KEY,
  WAITER_KITCHEN_TICKETS_KEY,
  WAITER_LIVE_TABLES_KEY,
  WAITER_MENU_ITEMS_KEY,
  WAITER_ORDER_DETAIL_KEY,
  WAITER_READY_TICKETS_KEY,
  WAITER_TABLE_ORDERS_KEY,
  WaiterKitchenTicketListSchema,
  WaiterKitchenTicketSchema,
  WaiterMenuItemListSchema,
  WaiterMenuItemSchema,
  WaiterOrderLineInputSchema,
  extractWaiterApiErrorMessage,
  getReadyKitchenItems,
  mergeOrderLineItems,
};

function deriveFallbackFloorState(order: OrderView | null): FloorState {
  if (!order) return "FREE";
  const balance =
    order.balanceDue ??
    Math.max(0, Number((order.grandTotal - (order.paidAmount ?? 0)).toFixed(2)));
  if (order.kitchenStatus === "SERVED" && balance > 0) {
    return "BILL_DUE";
  }
  if (order.kitchenStatus === "READY") {
    return "READY";
  }
  if (
    order.kitchenStatus === "QUEUED" ||
    order.kitchenStatus === "PREPARING"
  ) {
    return "COOKING";
  }
  return balance > 0 ? "BILL_DUE" : "OCCUPIED";
}

function buildFallbackLiveTables(
  tables: DiningTable[],
  openOrders: OrderView[],
): LiveTableStatusDto[] {
  const orderByTableCode = new Map<string, OrderView>();
  for (const order of openOrders) {
    if (order.status === "CANCELLED") continue;
    const code = order.tableCode?.trim();
    if (!code || orderByTableCode.has(code)) continue;
    orderByTableCode.set(code, order);
  }

  return tables
    .filter((table) => table.active)
    .map((table) => {
      const activeOrder = orderByTableCode.get(table.tableCode) ?? null;
      const grandTotal = activeOrder?.grandTotal ?? 0;
      const paidAmount = activeOrder?.paidAmount ?? 0;
      const balanceDue =
        activeOrder?.balanceDue ??
        Math.max(0, Number((grandTotal - paidAmount).toFixed(2)));
      const itemCount = activeOrder
        ? activeOrder.items.reduce((sum, line) => sum + line.quantity, 0)
        : 0;

      return {
        tableId: table.id,
        tableCode: table.tableCode,
        tableLabel: table.label?.trim() || table.tableCode,
        active: table.active,
        floorState: deriveFallbackFloorState(activeOrder),
        orderId: activeOrder?.id ?? null,
        orderNumber: activeOrder?.orderNumber ?? null,
        orderStatus: activeOrder?.status ?? null,
        orderSource: activeOrder?.orderSource ?? null,
        kitchenStatus: activeOrder?.kitchenStatus ?? null,
        paymentStatus: activeOrder?.paymentStatus ?? null,
        itemCount,
        grandTotal,
        paidAmount,
        balanceDue,
        customerName: activeOrder?.customerName ?? null,
        createdAt: activeOrder?.createdAt ?? table.createdAt ?? null,
        updatedAt: activeOrder?.updatedAt ?? table.updatedAt ?? null,
        items: activeOrder
          ? activeOrder.items.map((line) => ({
              id: line.id,
              menuItemId: line.menuItemId ?? null,
              name: line.name,
              quantity: line.quantity,
              price: line.price,
              lineTotal: line.lineTotal,
            }))
          : [],
      };
    });
}

function isMissingLiveEndpointError(error: unknown): boolean {
  if (!axios.isAxiosError(error)) return false;
  const status = error.response?.status;
  if (status === 404) return true;
  if (status === 500) {
    const code = (error.response?.data as { code?: unknown } | undefined)?.code;
    return code === "INTERNAL_ERROR";
  }
  return false;
}

/**
 * Fetches live floor status for all active dining tables (`GET /api/v1/tables/live`).
 * Falls back cleanly to combining `GET /tables` + `GET /orders` if running
 * against an older backend container build without `/tables/live`.
 */
export async function fetchLiveTables(
  signal?: AbortSignal,
): Promise<LiveTableStatusDto[]> {
  try {
    const response = await apiClient.get<unknown>("/tables/live", { signal });
    return LiveTableStatusListSchema.parse(response.data);
  } catch (error) {
    if (!isMissingLiveEndpointError(error)) {
      throw error;
    }
    const [tables, ordersPage] = await Promise.all([
      getTables(signal),
      getOrders({ status: "OPEN", size: 100 }, signal).catch(() => ({
        content: [] as OrderView[],
      })),
    ]);
    return buildFallbackLiveTables(tables, ordersPage.content);
  }
}

/** Fetches the active customer assistance calls for the signed-in hotel. */
export async function fetchCustomerCalls(
  signal?: AbortSignal,
): Promise<CustomerCallResponse[]> {
  const response = await apiClient.get<unknown>("/waiter/customer-calls", { signal });
  return z.array(CustomerCallResponseSchema).parse(response.data);
}

/** Marks one active customer call as attended. */
export async function attendCustomerCall(
  requestId: string,
): Promise<CustomerCallResponse> {
  const cleanId = requestId.trim();
  if (!cleanId) throw new Error("Customer call ID is required.");
  const response = await apiClient.patch<unknown>(
    `/waiter/customer-calls/${encodeURIComponent(cleanId)}/attend`,
  );
  return CustomerCallResponseSchema.parse(response.data);
}

/**
 * Creates a new unpaid DINE_IN waiter order (`POST /api/v1/orders`).
 */
export async function createWaiterOrder(
  payload: CreateWaiterOrderPayload,
  idempotencyKey: string,
): Promise<OrderView> {
  const cleanKey = idempotencyKey.trim();
  if (!cleanKey) {
    throw new Error("Idempotency key is required.");
  }
  const validated = CreateWaiterOrderPayloadSchema.parse(payload);
  const response = await apiClient.post<unknown>("/orders", validated, {
    headers: {
      "Idempotency-Key": cleanKey,
    },
  });
  return orderViewSchema.parse(response.data);
}

/**
 * Replaces/appends items on an open unpaid order (`PATCH /api/v1/orders/{id}`).
 */
export async function appendWaiterOrderItems(
  orderId: string,
  items: WaiterOrderLineInput[],
): Promise<OrderView> {
  const cleanId = orderId.trim();
  if (!cleanId) {
    throw new Error("Order ID is required.");
  }
  const validated = AppendWaiterOrderItemsPayloadSchema.parse({ items });
  const response = await apiClient.patch<unknown>(
    `/orders/${encodeURIComponent(cleanId)}`,
    validated,
  );
  return orderViewSchema.parse(response.data);
}

/**
 * Marks a READY kitchen order as SERVED (`PATCH /api/v1/kitchen/orders/{id}/status`).
 */
export async function markOrderServed(
  orderId: string,
): Promise<WaiterKitchenTicket> {
  const cleanId = orderId.trim();
  if (!cleanId) {
    throw new Error("Order ID is required.");
  }
  const body = MarkServedRequestSchema.parse({
    kitchenStatus: "SERVED" satisfies KitchenStatus,
  });
  const response = await apiClient.patch<unknown>(
    `/kitchen/orders/${encodeURIComponent(cleanId)}/status`,
    body,
  );
  return WaiterKitchenTicketSchema.parse(response.data);
}

/**
 * Fetches full menu catalog including unavailable items (`GET /api/v1/menu/items/all`).
 */
export async function fetchWaiterMenuItems(
  signal?: AbortSignal,
): Promise<WaiterMenuItem[]> {
  const response = await apiClient.get<unknown>("/menu/items/all", { signal });
  return WaiterMenuItemListSchema.parse(response.data);
}

/**
 * Fetches full order details for an occupied table (`GET /api/v1/orders/{id}`).
 */
export async function fetchWaiterOrderDetail(
  orderId: string,
  signal?: AbortSignal,
): Promise<OrderView> {
  const cleanId = orderId.trim();
  if (!cleanId) {
    throw new Error("Order ID is required.");
  }
  const response = await apiClient.get<unknown>(
    `/orders/${encodeURIComponent(cleanId)}`,
    { signal },
  );
  return orderViewSchema.parse(response.data);
}

/** Fetches every open order for a table so earlier rounds remain visible. */
export async function fetchOpenTableOrders(
  tableCode: string,
  signal?: AbortSignal,
): Promise<OrderView[]> {
  const cleanTableCode = tableCode.trim();
  if (!cleanTableCode) return [];

  const firstPage = await getOrders(
    { status: "OPEN", page: 0, size: 100, sort: "createdAt,asc" },
    signal,
  );
  const orders = [...firstPage.content];
  const pageCount = Math.max(1, firstPage.totalPages);
  for (let page = 1; page < pageCount; page += 1) {
    if (signal?.aborted) break;
    const nextPage = await getOrders(
      { status: "OPEN", page, size: 100, sort: "createdAt,asc" },
      signal,
    );
    orders.push(...nextPage.content);
  }

  return orders.filter(
    (order) =>
      order.status === "OPEN" &&
      order.tableCode?.trim().toLocaleLowerCase() ===
        cleanTableCode.toLocaleLowerCase(),
  );
}

/**
 * Fetches READY kitchen tickets from `GET /api/v1/kitchen/orders`.
 */
export async function fetchReadyKitchenTickets(
  signal?: AbortSignal,
): Promise<WaiterKitchenTicket[]> {
  const tickets = await fetchKitchenTickets(signal);
  return tickets.filter((ticket) => getReadyKitchenItems(ticket).length > 0);
}

/**
 * Fetches all active kitchen rounds so the waiter can see each order's items and status.
 */
export async function fetchKitchenTickets(
  signal?: AbortSignal,
): Promise<WaiterKitchenTicket[]> {
  // The waiter table view needs completed ticket history as well as active tickets.
  // Older server builds ignore this flag and continue returning active tickets only.
  const response = await apiClient.get<unknown>("/kitchen/orders", {
    signal,
    params: { includeServed: true },
  });
  return WaiterKitchenTicketListSchema.parse(response.data);
}
