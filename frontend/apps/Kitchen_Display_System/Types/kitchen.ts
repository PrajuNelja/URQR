import { z } from "zod";
import {
  KitchenOrderItemSchema,
  KitchenOrderTicketSchema,
} from "@urqr/types";

export const KitchenStatusSchema = z.enum([
  "QUEUED",
  "PREPARING",
  "READY",
  "SERVED",
  "CANCELLED",
]);
export type KitchenStatus = z.infer<typeof KitchenStatusSchema>;

const KitchenDisplayItemSchema = KitchenOrderItemSchema.extend({
  imageUrl: z.string().nullable().optional(),
  station: z.string().nullable().optional(),
  uiKey: z.string().optional(),
  kitchenStatus: KitchenStatusSchema.optional(),
  kitchenStation: z.string().nullable().optional(),
  stationLabel: z.string().nullable().optional(),
  basePrepMinutes: z.number().int().positive().nullable().optional(),
  etaStatus: z.string().nullable().optional(),
  etaMinMinutes: z.number().int().nonnegative().nullable().optional(),
  etaMaxMinutes: z.number().int().nonnegative().nullable().optional(),
  overdue: z.boolean().nullable().optional(),
  overdueMinutes: z.number().int().positive().nullable().optional(),
  cancelReason: z.string().nullable().optional(),
  cancelledAt: z.string().nullable().optional(),
  cancelledFromStatus: z.enum(["QUEUED", "PREPARING", "READY"]).optional(),
}).passthrough();

export const KitchenTicketSchema = KitchenOrderTicketSchema.extend({
  orderId: z.string().optional(),
  roundNumber: z.number().int().positive().optional(),
  orderSource: z.string().nullable().optional(),
  orderType: z.string().nullable().optional(),
  tableCode: z.string().nullable().optional(),
  tableLabel: z.string().nullable().optional(),
  customerName: z.string().nullable().optional(),
  waiterName: z.string().nullable().optional(),
  chairCode: z.string().nullable().optional(),
  status: z.string().nullable().optional(),
  cancelledMidPrep: z.enum(["mid_prep", "after_prep"]).optional(),
  cancelReason: z.string().nullable().optional(),
  cancelledAt: z.string().nullable().optional(),
  parcelReadySince: z.number().optional(),
  parcelPickupHoldItemIds: z.array(z.string()).optional(),
  etaMinMinutes: z.number().int().nonnegative().nullable().optional(),
  etaMaxMinutes: z.number().int().nonnegative().nullable().optional(),
  overdue: z.boolean().nullable().optional(),
  overdueMinutes: z.number().int().positive().nullable().optional(),
  serverTime: z.string().nullable().optional(),
  kitchenStatus: KitchenStatusSchema,
  items: z.array(KitchenDisplayItemSchema),
}).passthrough();

export type KitchenDisplayItem = z.infer<typeof KitchenDisplayItemSchema>;
export type KitchenTicket = z.infer<typeof KitchenTicketSchema>;
export type KitchenLaneStatus = Exclude<KitchenStatus, "SERVED" | "CANCELLED">;

export const MenuItemSchema = z.object({
  id: z.string().min(1),
  categoryId: z.string().nullable().optional(),
  categoryName: z.string().nullable().optional(),
  name: z.string().min(1),
  price: z.union([z.number(), z.string()]),
  available: z.boolean(),
  kitchenStation: z.string().nullable().optional(),
  stationLabel: z.string().nullable().optional(),
  prepTimeMinutes: z.number().int().positive().nullable().optional(),
  imageUrl: z.string().nullable().optional(),
}).passthrough();
export type MenuItem = z.infer<typeof MenuItemSchema>;

export interface KitchenToast {
  id: number;
  message: string;
  type: "success" | "info" | "warning";
}

export interface KitchenCancelledAlert {
  orderId: string;
  orderNumber: string;
  reason?: string;
  cancelledAt: string;
  eventId?: string;
}
