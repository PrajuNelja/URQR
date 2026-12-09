import { z } from "zod";

export const PublicOrderStatusSchema = z.enum([
  "QUEUED",
  "PREPARING",
  "READY",
  "SERVED",
  "CANCELLED",
]);
export type PublicOrderStatus = z.infer<typeof PublicOrderStatusSchema>;

export const PublicMenuCategorySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  sortOrder: z.number().int().nonnegative().optional(),
});
export type PublicMenuCategory = z.infer<typeof PublicMenuCategorySchema>;

export const PublicMenuItemSchema = z.object({
  id: z.string().min(1),
  categoryId: z.string().min(1),
  name: z.string().min(1),
  pricePaise: z.number().int().nonnegative(),
  cgstRate: z.number().min(0).max(100),
  sgstRate: z.number().min(0).max(100),
  available: z.boolean(),
  veg: z.boolean(),
  description: z.string().nullable().optional(),
});
export type PublicMenuItem = z.infer<typeof PublicMenuItemSchema>;

export const PublicMenuResponseSchema = z.object({
  hotelName: z.string().min(1),
  hotelCode: z.string().min(1),
  tableCode: z.string().min(1),
  tableLabel: z.string().min(1),
  categories: z.array(PublicMenuCategorySchema),
  items: z.array(PublicMenuItemSchema),
});
export type PublicMenuResponse = z.infer<typeof PublicMenuResponseSchema>;

export const PublicOrderItemRequestSchema = z
  .object({
    menuItemId: z.string().min(1, "Menu item ID is required"),
    quantity: z.number().int().min(1).max(99),
    notes: z.string().trim().min(1).max(500).optional(),
    addons: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  })
  .strict();
export type PublicOrderItemRequest = z.infer<typeof PublicOrderItemRequestSchema>;

export const CreatePublicOrderRequestSchema = z
  .object({
    items: z
      .array(PublicOrderItemRequestSchema)
      .min(1, "At least one item is required"),
    customerName: z.string().trim().min(1).max(100).optional(),
    customerPhone: z
      .string()
      .trim()
      .regex(/^[0-9+().\-\s]{5,32}$/, "Enter a valid phone number")
      .optional(),
  })
  .strict();
export type CreatePublicOrderRequest = z.infer<
  typeof CreatePublicOrderRequestSchema
>;

export const CreatePublicOrderResponseSchema = z.object({
  orderId: z.string().min(1),
  orderNumber: z.string().min(1),
  trackingToken: z.string().min(1),
  kitchenStatus: PublicOrderStatusSchema,
  subtotalPaise: z.number().int().nonnegative(),
  taxPaise: z.number().int().nonnegative(),
  totalPaise: z.number().int().nonnegative(),
  createdAt: z.string().min(1),
});
export type CreatePublicOrderResponse = z.infer<
  typeof CreatePublicOrderResponseSchema
>;

export const PublicOrderTrackedItemSchema = z.object({
  id: z
    .preprocess(
      (value) => (value === null ? undefined : value),
      z.string().min(1).optional(),
    ),
  menuItemId: z.string().min(1),
  name: z.string().min(1),
  quantity: z.number().int().positive(),
  unitPricePaise: z.number().int().nonnegative(),
  lineTotalPaise: z.number().int().nonnegative(),
  notes: z.string().nullable().optional(),
  addons: z.array(z.string()).nullable().optional(),
});
export type PublicOrderTrackedItem = z.infer<
  typeof PublicOrderTrackedItemSchema
>;

export const PublicOrderTrackingResponseSchema = z.object({
  orderId: z.string().min(1),
  orderNumber: z.string().min(1),
  hotelName: z.string().min(1).optional(),
  tableCode: z.string().min(1).optional(),
  tableLabel: z.string().min(1).optional(),
  kitchenStatus: PublicOrderStatusSchema,
  items: z.array(PublicOrderTrackedItemSchema).min(1),
  subtotalPaise: z.number().int().nonnegative(),
  cgstPaise: z.number().int().nonnegative().optional(),
  sgstPaise: z.number().int().nonnegative().optional(),
  taxPaise: z.number().int().nonnegative(),
  totalPaise: z.number().int().nonnegative(),
  createdAt: z.string().min(1),
  updatedAt: z.string().nullable().optional(),
  kitchenUpdatedAt: z.string().nullable().optional(),
});
export type PublicOrderTrackingResponse = z.infer<
  typeof PublicOrderTrackingResponseSchema
>;

export const PublicRealtimeTokenRequestSchema = z
  .object({
    orderId: z.string().min(1, "Order ID is required"),
    trackingToken: z.string().min(1, "Tracking token is required"),
  })
  .strict();
export type PublicRealtimeTokenRequest = z.infer<
  typeof PublicRealtimeTokenRequestSchema
>;

export const PublicRealtimeTokenResponseSchema = z.object({
  connectionToken: z.string().min(1),
  subscriptionToken: z.string().min(1),
  channel: z
    .string()
    .regex(
      /^hotel:[^:]+:order:[^:]+$/,
      "Channel must be scoped to hotel:{hotelId}:order:{orderId}",
    ),
  expiresAt: z.string().min(1),
});
export type PublicRealtimeTokenResponse = z.infer<
  typeof PublicRealtimeTokenResponseSchema
>;
