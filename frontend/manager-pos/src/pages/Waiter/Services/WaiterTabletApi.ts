import axios from "axios";
import { z } from "zod";
import type { KitchenStatus } from "@urqr/types";

import { apiClient } from "../../../lib/apiClient";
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

const FallbackChairSchema = z.object({
  id: z.string().min(1),
  chairCode: z.string().trim().min(1),
  active: z.boolean().default(true),
  createdAt: z.string().nullable().optional(),
  updatedAt: z.string().nullable().optional(),
});

type FallbackChair = z.infer<typeof FallbackChairSchema>;

function deriveAggregatedFloorState(
  orders: OrderView[],
  totalBalance: number,
): FloorState {
  if (orders.length === 0) return "FREE";
  if (orders.some((o) => o.kitchenStatus === "READY")) return "READY";
  if (
    orders.some(
      (o) => o.kitchenStatus === "QUEUED" || o.kitchenStatus === "PREPARING",
    )
  ) {
    return "COOKING";
  }
  return totalBalance > 0 ? "BILL_DUE" : "OCCUPIED";
}

function buildFallbackLiveChairs(
  chairs: FallbackChair[],
  openOrders: OrderView[],
): LiveTableStatusDto[] {
  const ordersByChairCode = new Map<string, OrderView[]>();
  for (const order of openOrders) {
    if (order.status === "CANCELLED" || order.paymentStatus === "PAID") continue;
    const balance =
      order.balanceDue ??
      Math.max(0, Number((order.grandTotal - (order.paidAmount ?? 0)).toFixed(2)));
    if (balance <= 0 && order.status !== "OPEN") continue;
    const code = (order.chairCode ?? order.tableCode)?.trim();
    if (!code) continue;
    const list = ordersByChairCode.get(code) ?? [];
    list.push(order);
    ordersByChairCode.set(code, list);
  }

  return chairs
    .filter((chair) => chair.active)
    .map((chair) => {
      const activeOrders = ordersByChairCode.get(chair.chairCode) ?? [];
      const latestOrder = activeOrders[0] ?? null;
      const grandTotal = Number(
        activeOrders.reduce((sum, o) => sum + o.grandTotal, 0).toFixed(2),
      );
      const paidAmount = Number(
        activeOrders.reduce((sum, o) => sum + (o.paidAmount ?? 0), 0).toFixed(2),
      );
      const balanceDue = Number(
        activeOrders
          .reduce(
            (sum, o) =>
              sum +
              (o.balanceDue ??
                Math.max(0, Number((o.grandTotal - (o.paidAmount ?? 0)).toFixed(2)))),
            0,
          )
          .toFixed(2),
      );
      const itemCount = activeOrders.reduce(
        (sum, o) => sum + o.items.reduce((s, line) => s + line.quantity, 0),
        0,
      );
      const aggregatedKitchenStatus = activeOrders.some(
        (o) => o.kitchenStatus === "READY",
      )
        ? "READY"
        : activeOrders.some((o) => o.kitchenStatus === "PREPARING")
          ? "PREPARING"
          : activeOrders.some((o) => o.kitchenStatus === "QUEUED")
            ? "QUEUED"
            : latestOrder?.kitchenStatus ?? null;
      const aggregatedPaymentStatus =
        activeOrders.length === 0
          ? null
          : activeOrders.some(
                (o) => o.paymentStatus === "PARTIAL" || (o.paidAmount ?? 0) > 0,
              )
            ? "PARTIAL"
            : "UNPAID";

      return {
        tableId: chair.id,
        tableCode: chair.chairCode,
        chairCode: chair.chairCode,
        tableLabel: chair.chairCode,
        active: chair.active,
        floorState: deriveAggregatedFloorState(activeOrders, balanceDue),
        orderId: latestOrder?.id ?? null,
        orderNumber: latestOrder?.orderNumber ?? null,
        orderStatus: latestOrder?.status ?? null,
        orderSource: latestOrder?.orderSource ?? null,
        kitchenStatus: aggregatedKitchenStatus,
        paymentStatus: aggregatedPaymentStatus,
        itemCount,
        grandTotal,
        paidAmount,
        balanceDue,
        customerName: latestOrder?.customerName ?? null,
        createdAt: latestOrder?.createdAt ?? chair.createdAt ?? null,
        updatedAt: latestOrder?.updatedAt ?? chair.updatedAt ?? null,
        items: activeOrders.flatMap((ord) =>
          ord.items.map((line) => ({
            id: line.id,
            menuItemId: line.menuItemId ?? null,
            name: line.name,
            quantity: line.quantity,
            price: line.price,
            lineTotal: line.lineTotal,
          })),
        ),
      };
    });
}

async function fetchFallbackChairs(signal?: AbortSignal): Promise<FallbackChair[]> {
  try {
    const response = await apiClient.get<unknown>("/chairs/assigned", { signal });
    return z.array(FallbackChairSchema).parse(response.data);
  } catch (error) {
    if (
      (axios.isAxiosError(error) && error.response?.status === 403) ||
      isMissingLiveEndpointError(error)
    ) {
      const response = await apiClient.get<unknown>("/chairs", { signal });
      return z.array(FallbackChairSchema).parse(response.data);
    }
    throw error;
  }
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
 * Fetches live floor status for active chairs (`GET /api/v1/chairs/live`).
 * Falls back cleanly to combining `GET /chairs/assigned` (or `/chairs`) + `GET /orders`
 * if running against an older backend container build without `/chairs/live`.
 */
export async function fetchLiveTables(
  signal?: AbortSignal,
): Promise<LiveTableStatusDto[]> {
  try {
    const response = await apiClient.get<unknown>("/chairs/live", { signal });
    return LiveTableStatusListSchema.parse(response.data);
  } catch (error) {
    if (!isMissingLiveEndpointError(error)) {
      throw error;
    }
    const [chairs, ordersPage] = await Promise.all([
      fetchFallbackChairs(signal),
      getOrders({ status: "OPEN", size: 100 }, signal).catch(() => ({
        content: [] as OrderView[],
      })),
    ]);
    return buildFallbackLiveChairs(chairs, ordersPage.content);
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
  return fetchOpenChairGroupOrders([tableCode], signal);
}

/** Fetches open orders for every chair that currently shares one bill. */
export async function fetchOpenChairGroupOrders(
  chairCodes: readonly string[],
  signal?: AbortSignal,
): Promise<OrderView[]> {
  const cleanCodes = new Set(
    chairCodes
      .map((chairCode) => chairCode.trim().toLocaleLowerCase())
      .filter(Boolean),
  );
  if (cleanCodes.size === 0) return [];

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
      cleanCodes.has(
        (order.chairCode ?? order.tableCode)?.trim().toLocaleLowerCase() ?? "",
      ),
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

const WaiterPaymentSelectionResponseSchema = z.object({
  orderIds: z.array(z.string()),
  method: z.enum(["CASH", "UPI", "CARD"]).nullable().optional(),
  upiUri: z.string().nullable().optional(),
  amountPaise: z.number().nonnegative().optional(),
});

/**
 * Broadcasts the waiter's currently selected checkout method (`CASH` | `UPI` | `CARD` | `NONE`)
 * to open guest QR screens (`PUT /api/v1/orders/waiter-payment-selection`) and returns the live UPI QR URI.
 */
export async function syncWaiterPaymentSelection(
  orderIds: string[],
  method: "CASH" | "UPI" | "CARD" | "NONE",
): Promise<{ upiUri: string | null } | null> {
  const cleanIds = Array.from(
    new Set(orderIds.map((id) => id.trim()).filter(Boolean)),
  ).slice(0, 20);
  if (cleanIds.length === 0) return null;

  try {
    const response = await apiClient.put<unknown>(
      "/orders/waiter-payment-selection",
      {
        orderIds: cleanIds,
        method,
      },
    );
    const parsed = WaiterPaymentSelectionResponseSchema.safeParse(response.data);
    return parsed.success ? { upiUri: parsed.data.upiUri ?? null } : null;
  } catch {
    return null;
  }
}
