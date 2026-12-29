import axios from "axios";
import { z } from "zod";
import {
  KitchenOrderItemSchema,
  KitchenStatusSchema,
  PublicItemPromoEvaluationSchema,
  type KitchenStatus,
} from "@urqr/types";

import { apiClient } from "../../lib/apiClient";
import { getTables, type DiningTable } from "../../lib/tablesApi";
import { getOrders } from "../Table_Management/Components/Dashboard/ordersApi";
import {
  orderViewSchema,
  type BackendKitchenStatus,
  type BackendOrderSource,
  type BackendOrderStatus,
  type BackendPaymentStatus,
  type OrderLineView,
  type OrderView,
} from "../Table_Management/Types/Orders";

export const WAITER_LIVE_TABLES_KEY = ["pos", "live-tables"] as const;
export const WAITER_READY_TICKETS_KEY = ["pos", "waiter-ready-tickets"] as const;
export const WAITER_KITCHEN_TICKETS_KEY = ["pos", "waiter-kitchen-tickets"] as const;
export const WAITER_MENU_ITEMS_KEY = ["pos", "waiter-menu-items"] as const;
export const WAITER_ORDER_DETAIL_KEY = ["pos", "waiter-order-detail"] as const;
export const WAITER_TABLE_ORDERS_KEY = ["pos", "waiter-table-orders"] as const;
export const WAITER_CUSTOMER_CALLS_KEY = ["pos", "waiter-customer-calls"] as const;

export const CustomerCallResponseSchema = z.object({
  id: z.string().min(1),
  tableCode: z.string().min(1),
  tableLabel: z.string().min(1),
  requestType: z.enum(["WAITER_CALL", "BILL_SETTLEMENT"]),
  message: z.string(),
  status: z.enum(["OPEN", "ATTENDED"]),
  createdAt: z.string().min(1),
});
export type CustomerCallResponse = z.infer<typeof CustomerCallResponseSchema>;

export const FLOOR_STATES = [
  "FREE",
  "OCCUPIED",
  "COOKING",
  "READY",
  "BILL_DUE",
] as const;

export type FloorState = (typeof FLOOR_STATES)[number];

const FLOOR_STATE_ALIAS_MAP: Record<string, FloorState> = {
  FREE: "FREE",
  AVAILABLE: "FREE",
  OCCUPIED: "OCCUPIED",
  COOKING: "COOKING",
  QUEUED: "COOKING",
  PREPARING: "COOKING",
  READY: "READY",
  READY_TO_SERVE: "READY",
  BILL_DUE: "BILL_DUE",
  BILLDUE: "BILL_DUE",
  SERVED: "BILL_DUE",
};

export const FloorStateSchema = z.preprocess((raw) => {
  if (typeof raw !== "string") return raw;
  const normalized = raw.trim().toUpperCase().replace(/[\s-]+/g, "_");
  return FLOOR_STATE_ALIAS_MAP[normalized] ?? normalized;
}, z.enum(FLOOR_STATES));

const OptionalFiniteNumberSchema = z.preprocess((value) => {
  if (value === null || value === undefined || value === "") return undefined;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : value;
  }
  return value;
}, z.number().finite().nonnegative().optional());

const OptionalIntCountSchema = z.preprocess((value) => {
  if (value === null || value === undefined || value === "") return undefined;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : value;
  }
  return value;
}, z.number().int().nonnegative().optional());

export const LiveTableLineSummarySchema = z.object({
  id: z.string().min(1).optional(),
  menuItemId: z.string().min(1).nullable().optional(),
  name: z.string().min(1),
  quantity: z.number().int().min(1).max(999),
  price: OptionalFiniteNumberSchema,
  lineTotal: OptionalFiniteNumberSchema,
});

export type LiveTableLineSummary = z.infer<typeof LiveTableLineSummarySchema>;

/**
 * Matches frozen backend `LiveTableStatusDto` returned by `GET /api/v1/tables/live`.
 */
export const LiveTableStatusRawSchema = z.object({
  tableId: z.string().min(1).optional(),
  id: z.string().min(1).optional(),
  tableCode: z.string().trim().min(1),
  tableLabel: z.string().nullable().optional(),
  label: z.string().nullable().optional(),
  active: z.boolean().optional(),
  floorState: FloorStateSchema,
  orderId: z.string().min(1).nullable().optional(),
  activeOrderId: z.string().min(1).nullable().optional(),
  orderNumber: z.string().nullable().optional(),
  orderStatus: z.enum(["OPEN", "COMPLETED", "CANCELLED"]).nullable().optional(),
  orderSource: z.enum(["POS", "QR_CUSTOMER", "WAITER"]).nullable().optional(),
  kitchenStatus: KitchenStatusSchema.nullable().optional(),
  paymentStatus: z.enum(["UNPAID", "PARTIAL", "PAID"]).nullable().optional(),
  itemCount: OptionalIntCountSchema,
  grandTotal: OptionalFiniteNumberSchema,
  paidAmount: OptionalFiniteNumberSchema,
  balanceDue: OptionalFiniteNumberSchema,
  customerName: z.string().nullable().optional(),
  createdAt: z.string().nullable().optional(),
  updatedAt: z.string().nullable().optional(),
  items: z.array(LiveTableLineSummarySchema).nullable().optional(),
});

export interface LiveTableStatusDto {
  tableId: string;
  tableCode: string;
  tableLabel: string;
  active: boolean;
  floorState: FloorState;
  orderId: string | null;
  orderNumber: string | null;
  orderStatus: BackendOrderStatus | null;
  orderSource: BackendOrderSource | null;
  kitchenStatus: BackendKitchenStatus | null;
  paymentStatus: BackendPaymentStatus | null;
  itemCount: number;
  grandTotal: number;
  paidAmount: number;
  balanceDue: number;
  customerName: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  items: LiveTableLineSummary[];
}

function normalizeLiveFloorState(
  rawState: FloorState,
  orderId: string | null,
  kitchenStatus: BackendKitchenStatus | null,
  balanceDue: number,
): FloorState {
  if (!orderId) return rawState;
  if (kitchenStatus === "QUEUED" || kitchenStatus === "PREPARING") {
    return "COOKING";
  }
  if (kitchenStatus === "READY") {
    return "READY";
  }
  if (kitchenStatus === "SERVED") {
    return balanceDue > 0 ? "BILL_DUE" : rawState;
  }
  return rawState;
}

export const LiveTableStatusSchema = LiveTableStatusRawSchema.transform(
  (raw): LiveTableStatusDto => {
    const items = raw.items ?? [];
    const fallbackItemCount = items.reduce((sum, line) => sum + line.quantity, 0);
    const grandTotal = raw.grandTotal ?? 0;
    const paidAmount = raw.paidAmount ?? 0;
    const balanceDue =
      raw.balanceDue ??
      (raw.paymentStatus === "PAID"
        ? 0
        : Math.max(0, Number((grandTotal - paidAmount).toFixed(2))));
    const orderId = raw.orderId ?? raw.activeOrderId ?? null;
    const kitchenStatus = raw.kitchenStatus ?? null;

    return {
      tableId: raw.tableId ?? raw.id ?? raw.tableCode,
      tableCode: raw.tableCode,
      tableLabel:
        (raw.tableLabel ?? raw.label)?.trim() || raw.tableCode,
      active: raw.active ?? true,
      floorState: normalizeLiveFloorState(
        raw.floorState,
        orderId,
        kitchenStatus,
        balanceDue,
      ),
      orderId,
      orderNumber: raw.orderNumber ?? null,
      orderStatus: raw.orderStatus ?? null,
      orderSource: raw.orderSource ?? null,
      kitchenStatus,
      paymentStatus: raw.paymentStatus ?? null,
      itemCount: raw.itemCount ?? fallbackItemCount,
      grandTotal,
      paidAmount,
      balanceDue,
      customerName: raw.customerName ?? null,
      createdAt: raw.createdAt ?? null,
      updatedAt: raw.updatedAt ?? null,
      items,
    };
  },
);

export const LiveTableStatusListSchema = z.array(LiveTableStatusSchema);

/**
 * Matches `MenuItemController.AllItemDto` returned by `GET /api/v1/menu/items/all`.
 */
export const WaiterMenuItemAddonSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  priceDelta: z.preprocess((value) => {
    if (typeof value === "string") return Number(value);
    return value;
  }, z.number().finite().nonnegative()),
  available: z.boolean().optional().default(true),
  sortOrder: z.number().int().nonnegative().optional().default(0),
});

export const WaiterMenuItemSchema = z.object({
  id: z.string().min(1),
  categoryId: z.string().min(1),
  categoryName: z.string().nullable().optional(),
  name: z.string().min(1),
  imageUrl: z.string().nullable().optional(),
  price: z.preprocess((value) => {
    if (typeof value === "string") return Number(value);
    return value;
  }, z.number().finite().nonnegative()),
  available: z.boolean(),
  discountPercent: OptionalFiniteNumberSchema,
  cgstRate: OptionalFiniteNumberSchema,
  sgstRate: OptionalFiniteNumberSchema,
  vatRate: OptionalFiniteNumberSchema,
  kitchenStation: z.string().nullable().optional(),
  vegetarian: z.boolean().nullable().optional(),
  dietaryType: z.string().nullable().optional(),
  veg: z.boolean().nullable().optional(),
  isVeg: z.boolean().nullable().optional(),
  addons: z.array(WaiterMenuItemAddonSchema).optional(),
  promo: PublicItemPromoEvaluationSchema.nullable().optional(),
});

export type WaiterMenuItem = z.infer<typeof WaiterMenuItemSchema>;
export const WaiterMenuItemListSchema = z.array(WaiterMenuItemSchema);

export const WaiterOrderLineInputSchema = z.object({
  menuItemId: z
    .string()
    .trim()
    .min(1, "Menu item ID is required")
    .regex(
      /^[A-Za-z0-9_-]+$/,
      "Menu item ID may contain only letters, numbers, hyphens, or underscores",
    ),
  quantity: z.number().int().min(1).max(999),
  addonIds: z.array(z.string().trim().min(1)).max(40).optional(),
  notes: z.string().trim().max(500).optional(),
  comboSelections: z.record(z.string(), z.string()).optional(),
  expectedUnitPricePaise: z.number().int().nonnegative().optional(),
});

export type WaiterOrderLineInput = z.infer<typeof WaiterOrderLineInputSchema>;

export const CreateWaiterOrderPayloadSchema = z.object({
  items: z
    .array(WaiterOrderLineInputSchema)
    .min(1, "Select at least one item")
    .max(100, "Order cannot exceed 100 item lines"),
  tableCode: z.string().trim().min(1, "Table code is required").max(32),
  orderType: z.enum(["DINE_IN", "TAKEAWAY"]).default("DINE_IN"),
  payments: z
    .array(
      z.object({
        method: z.enum(["CASH", "UPI", "CARD"]),
        amount: z.number().positive(),
        reference: z.string().optional(),
      }),
    )
    .optional()
    .default([]),
});

export type CreateWaiterOrderPayload = z.input<typeof CreateWaiterOrderPayloadSchema>;

export const AppendWaiterOrderItemsPayloadSchema = z.object({
  items: z
    .array(WaiterOrderLineInputSchema)
    .min(1, "Select at least one item")
    .max(100, "Order cannot exceed 100 item lines"),
});

/**
 * Matches backend `KitchenOrderTicketDto` (`tableCode`, `tableLabel`, `orderSource`, `customerName`)
 * plus legacy `tableNumber` alias for full compatibility.
 */
export const WaiterKitchenTicketSchema = z.object({
  id: z.string().min(1),
  orderId: z.string().min(1).optional(),
  roundNumber: z.number().int().positive().optional(),
  orderNumber: z.string().min(1),
  items: z.array(KitchenOrderItemSchema),
  notes: z.string().nullable().optional(),
  kitchenStatus: KitchenStatusSchema,
  createdAt: z.string().min(1),
  kitchenUpdatedAt: z.string().nullable().optional(),
  orderSource: z.enum(["POS", "QR_CUSTOMER", "WAITER"]).nullable().optional(),
  orderType: z.string().nullable().optional(),
  tableCode: z.string().nullable().optional(),
  tableLabel: z.string().nullable().optional(),
  tableNumber: z.string().nullable().optional(),
  customerName: z.string().nullable().optional(),
});

export type WaiterKitchenTicket = z.infer<typeof WaiterKitchenTicketSchema>;
export const WaiterKitchenTicketListSchema = z.array(WaiterKitchenTicketSchema);

export function getReadyKitchenItems(ticket: WaiterKitchenTicket) {
  return ticket.items.filter(
    (item) => (item.kitchenStatus ?? ticket.kitchenStatus) === "READY",
  );
}

const MarkServedRequestSchema = z.object({
  kitchenStatus: z.literal("SERVED"),
});

export function extractWaiterApiErrorMessage(
  error: unknown,
  fallback = "Unable to complete request. Please try again.",
): string {
  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    const path = issue?.path?.length ? `${issue.path.join(".")}: ` : "";
    return issue ? `Invalid server response (${path}${issue.message}).` : fallback;
  }
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as
      | { message?: unknown; detail?: unknown; error?: unknown }
      | undefined;
    for (const key of ["message", "detail", "error"] as const) {
      const candidate = data?.[key];
      if (typeof candidate === "string" && candidate.trim().length > 0) {
        return candidate.trim();
      }
    }
    if (error.response?.status === 401) {
      return "Session expired. Please sign in again.";
    }
    if (error.response?.status === 403) {
      return "You do not have permission to perform this action.";
    }
    if (error.response?.status === 409) {
      return "Order state changed on the server. Refreshing latest table status.";
    }
  }
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message.trim();
  }
  return fallback;
}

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
  return WaiterKitchenTicketListSchema.parse(response.data).filter(
    (ticket) => ticket.orderType?.trim().toUpperCase() !== "TAKEAWAY",
  );
}

/**
 * Merges existing order lines with newly added item quantities by `menuItemId`
 * for `PATCH /api/v1/orders/{id}`, which replaces the full order item list.
 */
export function mergeOrderLineItems(
  existingLines: ReadonlyArray<Pick<OrderLineView, "menuItemId" | "quantity">>,
  addedQuantities: Record<string, number>,
): WaiterOrderLineInput[] {
  const merged = new Map<string, number>();

  for (const line of existingLines) {
    const id = line.menuItemId?.trim();
    if (!id || line.quantity <= 0) continue;
    merged.set(id, Math.min(999, (merged.get(id) ?? 0) + line.quantity));
  }

  for (const [rawId, rawQty] of Object.entries(addedQuantities)) {
    const id = rawId.trim();
    if (!id || !Number.isInteger(rawQty) || rawQty <= 0) continue;
    merged.set(id, Math.min(999, (merged.get(id) ?? 0) + rawQty));
  }

  return Array.from(merged.entries()).map(([menuItemId, quantity]) => ({
    menuItemId,
    quantity,
  }));
}
