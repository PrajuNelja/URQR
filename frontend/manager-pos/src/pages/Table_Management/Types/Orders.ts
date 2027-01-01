import { z } from "zod";
import { PaymentMethodSchema } from "@urqr/types";

export const orderStatusSchema = z.enum(["OPEN", "COMPLETED", "CANCELLED"]);
export type BackendOrderStatus = z.infer<typeof orderStatusSchema>;

export const paymentStatusSchema = z.enum(["UNPAID", "PARTIAL", "PAID"]);
export type BackendPaymentStatus = z.infer<typeof paymentStatusSchema>;

export const refundStatusSchema = z.enum(["NONE", "REFUNDED"]);
export type BackendRefundStatus = z.infer<typeof refundStatusSchema>;

export const orderSourceSchema = z.enum(["POS", "QR_CUSTOMER", "WAITER"]);
export type BackendOrderSource = z.infer<typeof orderSourceSchema>;

export const kitchenStatusSchema = z.enum([
  "QUEUED",
  "PREPARING",
  "READY",
  "SERVED",
]);
export type BackendKitchenStatus = z.infer<typeof kitchenStatusSchema>;

/**
 * Matches Spring Boot `PosOrderService.LineView`.
 */
export const orderLineViewSchema = z.object({
  id: z.string(),
  menuItemId: z.string().nullable().optional(),
  name: z.string(),
  price: z.number(),
  quantity: z.number().int(),
  discount: z.number(),
  cgst: z.number(),
  sgst: z.number(),
  vat: z.number(),
  lineTotal: z.number(),
  courseNumber: z.number().int().positive().optional(),
  kitchenStatus: z.string().nullable().optional(),
  cancelReason: z.string().nullable().optional(),
  cancelledAt: z.string().datetime({ offset: true }).nullable().optional(),
  addons: z.array(z.string()).optional(),
});

export type OrderLineView = z.infer<typeof orderLineViewSchema>;

/**
 * Matches Spring Boot `PosOrderService.OrderView`.
 */
export const orderViewSchema = z.object({
  id: z.string(),
  orderNumber: z.string(),
  status: orderStatusSchema,
  paymentStatus: paymentStatusSchema,
  paymentMethod: z
    .union([PaymentMethodSchema, z.literal("MIXED")])
    .transform((val) => (val === "MIXED" ? null : val))
    .nullable()
    .optional(),
  cashTendered: z.number().nonnegative().nullable().optional(),
  changeDue: z.number().nonnegative().nullable().optional(),
  subtotal: z.number(),
  discountTotal: z.number(),
  taxTotal: z.number(),
  grandTotal: z.number(),
  paidAmount: z.number().nonnegative().optional(),
  balanceDue: z.number().nonnegative().optional(),
  createdBy: z.string().nullable().optional(),
  cancelReason: z.string().nullable().optional(),
  cancelledAt: z.string().datetime({ offset: true }).nullable().optional(),
  vacatedAt: z.string().datetime({ offset: true }).nullable().optional(),
  refundStatus: refundStatusSchema.optional(),
  refundedAmount: z.number().nonnegative().optional(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
  eventId: z.string().nullable().optional(),
  orderSource: orderSourceSchema.optional(),
  tableId: z.string().nullable().optional(),
  tableCode: z.string().nullable().optional(),
  chairCode: z.string().nullable().optional(),
  tableLabel: z.string().nullable().optional(),
  customerName: z.string().nullable().optional(),
  customerPhone: z.string().nullable().optional(),
  kitchenStatus: kitchenStatusSchema.nullable().optional(),
  feedbackRating: z.number().int().min(1).max(5).nullable().optional(),
  feedbackTags: z.array(z.string()).nullable().optional(),
  feedbackCreatedAt: z.string().datetime({ offset: true }).nullable().optional(),
  items: z.array(orderLineViewSchema),
  openCashDrawer: z.boolean().optional(),
});

export type OrderView = z.infer<typeof orderViewSchema>;

const springPageMetaSchema = z.object({
  size: z.number().int(),
  number: z.number().int(),
  totalElements: z.number().int(),
  totalPages: z.number().int(),
});

/**
 * Matches Spring Data `Page<OrderView>` (supports both classic top-level
 * fields and Spring Boot `VIA_DTO` nested `page` object).
 */
export const ordersPageSchema = z
  .object({
    content: z.array(orderViewSchema),
    number: z.number().int().optional(),
    size: z.number().int().optional(),
    totalElements: z.number().int().optional(),
    totalPages: z.number().int().optional(),
    first: z.boolean().optional(),
    last: z.boolean().optional(),
    empty: z.boolean().optional(),
    page: springPageMetaSchema.optional(),
  })
  .transform((raw) => {
    const number = raw.page?.number ?? raw.number ?? 0;
    const size = raw.page?.size ?? raw.size ?? raw.content.length;
    const totalElements =
      raw.page?.totalElements ?? raw.totalElements ?? raw.content.length;
    const totalPages =
      raw.page?.totalPages ??
      raw.totalPages ??
      Math.max(1, size > 0 ? Math.ceil(totalElements / size) : 1);

    return {
      content: raw.content,
      number,
      size,
      totalElements,
      totalPages,
      first: raw.first ?? number === 0,
      last: raw.last ?? number + 1 >= totalPages,
      empty: raw.empty ?? raw.content.length === 0,
    };
  });

export type OrdersPage = z.infer<typeof ordersPageSchema>;

const istDateFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "2-digit",
  month: "short",
  year: "numeric",
});

const istTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
});

const istDateTimeFormatter = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
});

const inrCurrencyFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatIstDate(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return isoTimestamp;
  return istDateFormatter.format(date);
}

export function formatIstTime(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return "";
  return `${istTimeFormatter.format(date)} IST`;
}

export function formatIstDateTime(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return isoTimestamp;
  return `${istDateTimeFormatter.format(date)} IST`;
}

export function formatInr(amount: number): string {
  return inrCurrencyFormatter.format(amount);
}

/**
 * Returns today's calendar date in `Asia/Kolkata` (IST) as `YYYY-MM-DD`.
 */
export function getTodayIstDate(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/**
 * Converts `YYYY-MM-DD` IST dates into UTC ISO-8601 `Instant` bounds
 * compatible with `OrderController.list(@RequestParam Instant from, Instant to)`.
 */
export function istDateRangeToUtcInstants(
  from?: string,
  to?: string,
): { from?: string; to?: string } {
  const fromDate = from ? new Date(`${from}T00:00:00.000+05:30`) : null;
  const toDate = to ? new Date(`${to}T23:59:59.999+05:30`) : null;

  return {
    from:
      fromDate && !Number.isNaN(fromDate.getTime())
        ? fromDate.toISOString()
        : undefined,
    to:
      toDate && !Number.isNaN(toDate.getTime())
        ? toDate.toISOString()
        : undefined,
  };
}

export type OrderRefundKind =
  | "not-applicable"
  | "refunded"
  | "no-refund"
  | "unpaid";

export interface OrderRefundSummary {
  kind: OrderRefundKind;
  shortLabel: string;
  label: string;
  refundedAmount: number;
}

/**
 * Resolves consistent refund state across Orders Table, Order Drawer, and Analytics
 * for full refunds, partial refunds, cancelled without refund, and unpaid orders.
 */
export function resolveOrderRefundSummary(
  order: Pick<
    OrderView,
    "status" | "paymentStatus" | "refundStatus" | "refundedAmount" | "grandTotal"
  >,
): OrderRefundSummary {
  if (order.status !== "CANCELLED") {
    return {
      kind: "not-applicable",
      shortLabel: "—",
      label: "—",
      refundedAmount: 0,
    };
  }

  const explicitAmount =
    typeof order.refundedAmount === "number" &&
    Number.isFinite(order.refundedAmount) &&
    order.refundedAmount > 0
      ? order.refundedAmount
      : 0;

  if (order.refundStatus === "REFUNDED") {
    const amount = explicitAmount > 0 ? explicitAmount : order.grandTotal;
    return {
      kind: "refunded",
      shortLabel: "Refunded",
      label: `Refunded (${formatInr(amount)})`,
      refundedAmount: amount,
    };
  }

  if (order.refundStatus === "NONE") {
    if (order.paymentStatus === "UNPAID") {
      return {
        kind: "unpaid",
        shortLabel: "Not Paid",
        label: "Not Paid (No Refund)",
        refundedAmount: 0,
      };
    }
    return {
      kind: "no-refund",
      shortLabel: "No Refund",
      label: "No Refund",
      refundedAmount: 0,
    };
  }

  if (explicitAmount > 0) {
    return {
      kind: "refunded",
      shortLabel: "Refunded",
      label: `Refunded (${formatInr(explicitAmount)})`,
      refundedAmount: explicitAmount,
    };
  }

  if (order.paymentStatus === "PAID") {
    return {
      kind: "refunded",
      shortLabel: "Refunded",
      label: `Refunded (${formatInr(order.grandTotal)})`,
      refundedAmount: order.grandTotal,
    };
  }

  if (order.paymentStatus === "PARTIAL") {
    return {
      kind: "no-refund",
      shortLabel: "No Refund",
      label: "No Refund",
      refundedAmount: 0,
    };
  }

  return {
    kind: "unpaid",
    shortLabel: "Not Paid",
    label: "Not Paid (No Refund)",
    refundedAmount: 0,
  };
}
