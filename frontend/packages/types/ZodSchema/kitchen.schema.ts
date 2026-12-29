import { z } from "zod";

export const KitchenStatusSchema = z.enum([
  "QUEUED",
  "PREPARING",
  "READY",
  "SERVED",
]);

export type KitchenStatus = z.infer<typeof KitchenStatusSchema>;

export const DEFAULT_KITCHEN_STATIONS = [
  "ALL",
  "HOT_KITCHEN",
  "GRILL",
  "BEVERAGES",
  "DESSERTS",
] as const;

export const KitchenStationSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]+/g, "_").toUpperCase())
  .pipe(z.string().regex(/^[A-Z0-9_]{2,32}$/, "Invalid kitchen station code"));

export type KitchenStation = z.infer<typeof KitchenStationSchema>;

export const KitchenOrderItemSchema = z.object({
  id: z.preprocess(
    (value) => (value === null ? undefined : value),
    z.string().min(1).optional(),
  ),
  menuItemId: z.string().nullable().optional(),
  name: z.string().min(1),
  imageUrl: z.string().nullable().optional(),
  quantity: z.number().int().positive(),
  notes: z.string().nullable().optional(),
  addons: z.array(z.string()).nullable().optional(),
  kitchenStatus: KitchenStatusSchema.optional(),
  kitchenUpdatedAt: z.string().nullable().optional(),
  kitchenStation: z.string().nullable().optional(),
  stationLabel: z.string().nullable().optional(),
  basePrepMinutes: z.number().int().positive().nullable().optional(),
  etaStatus: z.string().nullable().optional(),
  etaMinMinutes: z.number().int().nonnegative().nullable().optional(),
  etaMaxMinutes: z.number().int().nonnegative().nullable().optional(),
  overdue: z.boolean().nullable().optional(),
  overdueMinutes: z.number().int().positive().nullable().optional(),
});

export type KitchenOrderItem = z.infer<typeof KitchenOrderItemSchema>;

export const KitchenOrderTicketSchema = z.object({
  id: z.string().min(1),
  orderId: z.string().min(1).optional(),
  roundNumber: z.number().int().positive().optional(),
  orderNumber: z.string().min(1),
  kitchenStatus: KitchenStatusSchema,
  status: z.enum(["OPEN", "COMPLETED", "CANCELLED"]).nullable().optional(),
  tableNumber: z.string().nullable().optional(),
  tableLabel: z.string().nullable().optional(),
  tableCode: z.string().nullable().optional(),
  chairCode: z.string().nullable().optional(),
  orderType: z.string().nullable().optional(),
  orderSource: z.string().nullable().optional(),
  customerName: z.string().nullable().optional(),
  waiterName: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  items: z.array(KitchenOrderItemSchema),
  createdAt: z.string().min(1),
  updatedAt: z.string().nullable().optional(),
  kitchenUpdatedAt: z.string().nullable().optional(),
  createdBy: z.string().nullable().optional(),
  urgent: z.preprocess(
    (value) => (value === null ? undefined : value),
    z.boolean().optional(),
  ),
  etaMinMinutes: z.number().int().nonnegative().nullable().optional(),
  etaMaxMinutes: z.number().int().nonnegative().nullable().optional(),
  overdue: z.boolean().nullable().optional(),
  overdueMinutes: z.number().int().positive().nullable().optional(),
  serverTime: z.string().nullable().optional(),
});

export type KitchenOrderTicket = z.infer<typeof KitchenOrderTicketSchema>;

export const UpdateKitchenStatusSchema = z
  .object({
    kitchenStatus: KitchenStatusSchema,
  })
  .strict();

export type UpdateKitchenStatus = z.infer<typeof UpdateKitchenStatusSchema>;
