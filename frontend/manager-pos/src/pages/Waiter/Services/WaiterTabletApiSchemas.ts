import { z } from "zod";
import { KitchenOrderItemSchema, KitchenStatusSchema } from "@urqr/types";

import type { BackendKitchenStatus } from "../../Table_Management/Types/Orders";
import type {
  FloorState,
  LiveTableStatusDto,
  WaiterKitchenTicket,
} from "../Types/waiterTablet.types";

export const WAITER_LIVE_TABLES_KEY = ["pos", "live-tables"] as const;
export const WAITER_READY_TICKETS_KEY = ["pos", "waiter-ready-tickets"] as const;
export const WAITER_KITCHEN_TICKETS_KEY = ["pos", "waiter-kitchen-tickets"] as const;
export const WAITER_MENU_ITEMS_KEY = ["pos", "waiter-menu-items"] as const;
export const WAITER_ORDER_DETAIL_KEY = ["pos", "waiter-order-detail"] as const;
export const WAITER_TABLE_ORDERS_KEY = ["pos", "waiter-table-orders"] as const;
export const WAITER_CUSTOMER_CALLS_KEY = ["pos", "waiter-customer-calls"] as const;

export const CustomerCallResponseSchema = z
  .object({
    id: z.string().min(1),
    tableCode: z.string().nullable().optional(),
    chairCode: z.string().nullable().optional(),
    tableLabel: z.string().min(1),
    requestType: z.enum(["WAITER_CALL", "BILL_SETTLEMENT"]),
    message: z.string(),
    status: z.enum(["OPEN", "ATTENDED"]),
    createdAt: z.string().min(1),
  })
  .transform((raw) => {
    const resolvedCode = (raw.chairCode ?? raw.tableCode ?? raw.tableLabel).trim();
    return {
      id: raw.id,
      tableCode: resolvedCode,
      chairCode: raw.chairCode ?? null,
      tableLabel: raw.tableLabel,
      requestType: raw.requestType,
      message: raw.message,
      status: raw.status,
      createdAt: raw.createdAt,
    };
  });

export const FLOOR_STATES = [
  "FREE",
  "OCCUPIED",
  "COOKING",
  "READY",
  "BILL_DUE",
  "VACATE_PENDING",
] as const;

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
  VACATE_PENDING: "VACATE_PENDING",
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

export const LiveTableStatusRawSchema = z
  .object({
    tableId: z.string().min(1).optional(),
    chairId: z.string().min(1).optional(),
    id: z.string().min(1).optional(),
    tableCode: z.string().trim().min(1).optional(),
    chairCode: z.string().trim().min(1).optional(),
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
    billGroupId: z.string().nullable().optional(),
    billGroupChairCodes: z.array(z.string()).optional(),
    billGroupFloorState: FloorStateSchema.optional(),
    billGroupGrandTotal: OptionalFiniteNumberSchema,
    billGroupBalanceDue: OptionalFiniteNumberSchema,
    billGroupItemCount: OptionalIntCountSchema,
    billGroupWaiterNames: z.array(z.string()).optional(),
    customerName: z.string().nullable().optional(),
    createdAt: z.string().nullable().optional(),
    updatedAt: z.string().nullable().optional(),
    items: z.array(LiveTableLineSummarySchema).nullable().optional(),
  })
  .refine((raw) => Boolean(raw.chairCode || raw.tableCode), {
    message: "Chair code is required",
  });

function normalizeLiveFloorState(
  rawState: FloorState,
  orderId: string | null,
  kitchenStatus: BackendKitchenStatus | null,
  balanceDue: number,
): FloorState {
  if (!orderId || rawState === "FREE") return "FREE";
  if (rawState === "VACATE_PENDING") return "VACATE_PENDING";
  if (kitchenStatus === "QUEUED" || kitchenStatus === "PREPARING") {
    return "COOKING";
  }
  if (kitchenStatus === "READY") {
    return "READY";
  }
  if (kitchenStatus === "SERVED") {
    return balanceDue > 0 ? "BILL_DUE" : "VACATE_PENDING";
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
    const orderStatus = raw.orderStatus ?? null;
    const paymentStatus = raw.paymentStatus ?? null;
    const floorState = normalizeLiveFloorState(
      raw.floorState,
      orderId,
      kitchenStatus,
      balanceDue,
    );
    const isFree = floorState === "FREE";

    const resolvedCode = (raw.chairCode ?? raw.tableCode ?? "").trim();

    return {
      tableId: raw.chairId ?? raw.tableId ?? raw.id ?? resolvedCode,
      tableCode: resolvedCode,
      chairCode: raw.chairCode ?? resolvedCode,
      tableLabel: (raw.tableLabel ?? raw.label)?.trim() || resolvedCode,
      active: raw.active ?? true,
      floorState,
      orderId: isFree ? null : orderId,
      orderNumber: isFree ? null : raw.orderNumber ?? null,
      orderStatus: isFree ? null : orderStatus,
      orderSource: isFree ? null : raw.orderSource ?? null,
      kitchenStatus: isFree ? null : kitchenStatus,
      paymentStatus: isFree ? null : paymentStatus,
      itemCount: isFree ? 0 : raw.itemCount ?? fallbackItemCount,
      grandTotal: isFree ? 0 : grandTotal,
      paidAmount: isFree ? 0 : paidAmount,
      balanceDue: isFree ? 0 : balanceDue,
      billGroupId: raw.billGroupId ?? null,
      billGroupChairCodes: raw.billGroupChairCodes ?? [],
      billGroupFloorState: raw.billGroupFloorState ?? "FREE",
      billGroupGrandTotal: raw.billGroupGrandTotal ?? null,
      billGroupBalanceDue: raw.billGroupBalanceDue ?? null,
      billGroupItemCount: raw.billGroupItemCount ?? 0,
      billGroupWaiterNames: raw.billGroupWaiterNames ?? [],
      customerName: isFree ? null : raw.customerName ?? null,
      createdAt: raw.createdAt ?? null,
      updatedAt: raw.updatedAt ?? null,
      items: isFree ? [] : items,
    };
  },
);

export const LiveTableStatusListSchema = z.array(LiveTableStatusSchema);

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
  imageUrl: z.string().nullable().optional(),
  vegetarian: z.boolean().nullable().optional(),
  dietaryType: z.string().nullable().optional(),
  veg: z.boolean().nullable().optional(),
  isVeg: z.boolean().nullable().optional(),
  addons: z.array(WaiterMenuItemAddonSchema).optional(),
});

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
  courseNumber: z.number().int().min(1).max(20).optional(),
});

export const CreateWaiterOrderPayloadSchema = z
  .object({
    items: z
      .array(WaiterOrderLineInputSchema)
      .min(1, "Select at least one item")
      .max(100, "Order cannot exceed 100 item lines"),
    chairCode: z.string().trim().min(1, "Chair code is required").max(32).optional(),
    tableCode: z.string().trim().min(1, "Chair code is required").max(32).optional(),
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
  })
  .refine((val) => Boolean(val.chairCode || val.tableCode), {
    message: "Chair code is required",
  });

export const AppendWaiterOrderItemsPayloadSchema = z.object({
  items: z
    .array(WaiterOrderLineInputSchema)
    .min(1, "Select at least one item")
    .max(100, "Order cannot exceed 100 item lines"),
});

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
  chairCode: z.string().nullable().optional(),
  tableLabel: z.string().nullable().optional(),
  tableNumber: z.string().nullable().optional(),
  customerName: z.string().nullable().optional(),
});

export const WaiterKitchenTicketListSchema = z.array(WaiterKitchenTicketSchema);

export function getReadyKitchenItems(ticket: WaiterKitchenTicket) {
  const seenIds = new Set<string>();
  return ticket.items.filter((item) => {
    if (!item.id) return false;
    if ((item.kitchenStatus ?? ticket.kitchenStatus) !== "READY") return false;
    if (seenIds.has(item.id)) return false;
    seenIds.add(item.id);
    return true;
  });
}

export const MarkServedRequestSchema = z.object({
  kitchenStatus: z.literal("SERVED"),
});
