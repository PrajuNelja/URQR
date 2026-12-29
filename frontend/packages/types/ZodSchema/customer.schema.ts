import { z } from "zod";
import { PaymentMethodSchema } from "./checkout.schema";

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

export const PublicMenuItemAddonSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  priceDeltaPaise: z.number().int().nonnegative(),
  available: z.boolean().optional().default(true),
  sortOrder: z.number().int().nonnegative().optional().default(0),
});
export type PublicMenuItemAddon = z.infer<typeof PublicMenuItemAddonSchema>;
export const PublicMenuAddonSchema = PublicMenuItemAddonSchema;
export type PublicMenuAddon = PublicMenuItemAddon;

export const PublicComboComponentPreviewSchema = z.object({
  menuItemId: z.string().min(1),
  name: z.string().min(1),
  kitchenStation: z.string().nullable().optional(),
  prepTimeMinutes: z.number().int().positive().nullable().optional(),
  available: z.boolean().default(true),
});
export type PublicComboComponentPreview = z.infer<typeof PublicComboComponentPreviewSchema>;

export const PublicComboChoiceOptionSchema = z.object({
  menuItemId: z.string().min(1),
  label: z.string().min(1),
  priceDeltaPaise: z.number().int().nonnegative().default(0),
  available: z.boolean().default(true),
  kitchenStation: z.string().nullable().optional(),
  prepTimeMinutes: z.number().int().positive().nullable().optional(),
});
export type PublicComboChoiceOption = z.infer<typeof PublicComboChoiceOptionSchema>;

export const PublicComboChoiceGroupSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  required: z.boolean().default(true),
  options: z.array(PublicComboChoiceOptionSchema),
});
export type PublicComboChoiceGroup = z.infer<typeof PublicComboChoiceGroupSchema>;

export const PublicItemPromoEvaluationSchema = z.object({
  itemId: z.string().min(1).optional(),
  promoApplied: z.boolean().default(false),
  promoSource: z.string().nullable().optional(),
  promoBadge: z.string().nullable().optional(),
  discountScope: z.string().nullable().optional(),
  basePricePaise: z.number().int().nonnegative(),
  effectiveUnitPricePaise: z.number().int().nonnegative(),
  promoSavingsPaise: z.number().int().nonnegative().default(0),
  happyHourEndsAt: z.string().nullable().optional(),
  maxPromoQtyPerOrder: z.number().int().positive().nullable().optional(),
  scheduleStatus: z.string().nullable().optional(),
  scheduleLabel: z.string().nullable().optional(),
  orderable: z.boolean().default(true),
  unavailableReason: z.string().nullable().optional(),
  isCombo: z.boolean().default(false),
  comboComponents: z.array(PublicComboComponentPreviewSchema).optional().default([]),
  comboChoiceGroups: z.array(PublicComboChoiceGroupSchema).optional().default([]),
  promoLabel: z.string().nullable().optional(),
});
export type PublicItemPromoEvaluation = z.infer<typeof PublicItemPromoEvaluationSchema>;

export const PublicCouponSummarySchema = z.object({
  code: z.string().min(1),
  discountType: z.string().min(1),
  discountValue: z.coerce.number().nonnegative(),
  minSpendPaise: z.number().int().nonnegative().default(0),
  maxDiscountPaise: z.number().int().nonnegative().nullable().optional(),
});
export type PublicCouponSummary = z.infer<typeof PublicCouponSummarySchema>;

export const PublicMenuItemSchema = z.object({
  id: z.string().min(1),
  categoryId: z.string().min(1),
  name: z.string().min(1),
  pricePaise: z.number().int().nonnegative(),
  cgstRate: z.number().min(0).max(100),
  sgstRate: z.number().min(0).max(100),
  available: z.boolean(),
  veg: z.boolean(),
  dietaryType: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  imageUrl: z.string().nullable().optional(),
  addons: z.array(PublicMenuItemAddonSchema).optional(),
  kitchenStation: z.string().nullable().optional(),
  stationLabel: z.string().nullable().optional(),
  prepTimeMinutes: z.number().int().positive().nullable().optional(),
  etaMinMinutes: z.number().int().positive().nullable().optional(),
  etaMaxMinutes: z.number().int().positive().nullable().optional(),
  promo: PublicItemPromoEvaluationSchema.nullable().optional(),
});
export type PublicMenuItem = z.infer<typeof PublicMenuItemSchema>;

export const PublicMenuResponseSchema = z.object({
  hotelName: z.string().min(1),
  hotelCode: z.string().min(1),
  tableCode: z.string().min(1),
  tableLabel: z.string().min(1),
  categories: z.array(PublicMenuCategorySchema),
  items: z.array(PublicMenuItemSchema),
  vacatePending: z.boolean().optional(),
  liveEtaEnabled: z.boolean().nullable().optional(),
  serverTime: z.string().nullable().optional(),
  combosHappyHourEnabled: z.boolean().nullable().optional(),
  coupons: z.array(PublicCouponSummarySchema).optional(),
});
export type PublicMenuResponse = z.infer<typeof PublicMenuResponseSchema>;

export const PublicOrderItemRequestSchema = z
  .object({
    menuItemId: z.string().min(1, "Menu item ID is required"),
    quantity: z.number().int().min(1).max(99),
    notes: z.string().trim().min(1).max(500).optional(),
    addons: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
    comboSelections: z.record(z.string(), z.string()).optional(),
    expectedUnitPricePaise: z.number().int().nonnegative().optional(),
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
    couponCode: z.string().trim().max(24).optional(),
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
  chairSessionToken: z.string().nullable().optional(),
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
  imageUrl: z.string().nullable().optional(),
  quantity: z.number().int().positive(),
  unitPricePaise: z.number().int().nonnegative(),
  lineTotalPaise: z.number().int().nonnegative(),
  kitchenStatus: PublicOrderStatusSchema.optional(),
  kitchenUpdatedAt: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  addons: z.array(z.string()).nullable().optional(),
  kitchenStation: z.string().nullable().optional(),
  stationLabel: z.string().nullable().optional(),
  basePrepMinutes: z.number().int().positive().nullable().optional(),
  etaStatus: z.string().nullable().optional(),
  etaMinMinutes: z.number().int().nonnegative().nullable().optional(),
  etaMaxMinutes: z.number().int().nonnegative().nullable().optional(),
  etaLabel: z.string().nullable().optional(),
  overdue: z.boolean().nullable().optional(),
});
export type PublicOrderTrackedItem = z.infer<
  typeof PublicOrderTrackedItemSchema
>;

export const PublicStationProgressSchema = z.object({
  stationCode: z.string().min(1),
  stationLabel: z.string().min(1),
  status: z.string().min(1),
  itemCount: z.number().int().nonnegative(),
  completedCount: z.number().int().nonnegative(),
  etaMinMinutes: z.number().int().nonnegative().nullable().optional(),
  etaMaxMinutes: z.number().int().nonnegative().nullable().optional(),
  etaLabel: z.string().nullable().optional(),
  overdue: z.boolean().nullable().optional(),
});
export type PublicStationProgress = z.infer<typeof PublicStationProgressSchema>;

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
  liveEtaEnabled: z.boolean().nullable().optional(),
  serverTime: z.string().nullable().optional(),
  etaStatus: z.string().nullable().optional(),
  etaMinMinutes: z.number().int().nonnegative().nullable().optional(),
  etaMaxMinutes: z.number().int().nonnegative().nullable().optional(),
  etaLabel: z.string().nullable().optional(),
  etaOverdue: z.boolean().nullable().optional(),
  stationProgress: z.array(PublicStationProgressSchema).nullable().optional(),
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

export const OrderFeedbackSchema = z.object({
  id: z.string().min(1).nullable().optional(),
  hotelId: z.string().min(1).nullable().optional(),
  orderId: z.string().min(1),
  orderNumber: z.string().min(1).nullable().optional(),
  tableCode: z.string().min(1).nullable().optional(),
  tableLabel: z.string().min(1).nullable().optional(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(1000).nullable().optional(),
  tags: z.array(z.string().min(1)).nullable().optional(),
  customerName: z.string().max(120).nullable().optional(),
  createdAt: z.string().min(1).nullable().optional(),
});
export type OrderFeedback = z.infer<typeof OrderFeedbackSchema>;

export const CreateOrderFeedbackRequestSchema = z
  .object({
    rating: z.number().int().min(1).max(5),
    comment: z.string().trim().max(1000).nullable().optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
    customerName: z.string().trim().max(120).nullable().optional(),
    trackingToken: z.string().min(1).optional(),
  })
  .strict();
export type CreateOrderFeedbackRequest = z.infer<
  typeof CreateOrderFeedbackRequestSchema
>;

export const PaymentIntentStatusSchema = z.enum([
  "CREATED",
  "PENDING",
  "PROCESSING",
  "SUCCEEDED",
  "FAILED",
  "CANCELLED",
  "EXPIRED",
]);
export type PaymentIntentStatus = z.infer<typeof PaymentIntentStatusSchema>;

export const PaymentIntentSchema = z.object({
  id: z.string().min(1),
  hotelId: z.string().min(1).nullable().optional(),
  orderId: z.string().min(1),
  orderNumber: z.string().min(1).nullable().optional(),
  method: PaymentMethodSchema,
  currency: z.string().length(3).optional(),
  amountPaise: z.number().int().nonnegative(),
  status: PaymentIntentStatusSchema,
  provider: z.string().min(1).nullable().optional(),
  providerIntentId: z.string().min(1).nullable().optional(),
  clientSecret: z.string().min(1).nullable().optional(),
  upiUri: z.string().min(1).nullable().optional(),
  referenceNo: z.string().max(120).nullable().optional(),
  failureReason: z.string().max(500).nullable().optional(),
  expiresAt: z.string().min(1).nullable().optional(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1).nullable().optional(),
});
export type PaymentIntent = z.infer<typeof PaymentIntentSchema>;

export const CreatePaymentIntentRequestSchema = z
  .object({
    orderId: z.string().min(1),
    method: PaymentMethodSchema,
    amountPaise: z.number().int().positive(),
    currency: z.string().trim().length(3).optional(),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
  })
  .strict();
export type CreatePaymentIntentRequest = z.infer<
  typeof CreatePaymentIntentRequestSchema
>;

export const ChairSplitModeSchema = z.enum(["FULL", "EQUAL", "ITEM_UNIT", "CUSTOM"]);
export type ChairSplitMode = z.infer<typeof ChairSplitModeSchema>;

export const ChairSplitAccessSchema = z.object({
  chairCode: z.string().min(1),
  splitAvailable: z.boolean(),
  splitJoinToken: z.string().nullable().optional(),
  remainingDuePaise: z.number().int().nonnegative(),
  grandTotalPaise: z.number().int().nonnegative(),
});
export type ChairSplitAccessResponse = z.infer<typeof ChairSplitAccessSchema>;

export const ChairSplitRoundOrderSchema = z.object({
  orderId: z.string().min(1),
  orderNumber: z.string().min(1),
  kitchenStatus: z.string().min(1),
  paymentStatus: z.string().min(1),
  grandTotalPaise: z.number().int().nonnegative(),
  paidPaise: z.number().int().nonnegative(),
  writeOffPaise: z.number().int().nonnegative(),
  trackingToken: z.string().nullable().optional(),
});
export type ChairSplitRoundOrder = z.infer<typeof ChairSplitRoundOrderSchema>;

export const ChairSplitUnitItemSchema = z.object({
  orderId: z.string().min(1),
  orderNumber: z.string().min(1),
  orderItemId: z.string().min(1),
  menuItemId: z.string().min(1),
  name: z.string().min(1),
  unitIndex: z.number().int().positive(),
  totalQuantity: z.number().int().positive(),
  addons: z.array(z.string()).default([]),
  unitTotalPaise: z.number().int().nonnegative(),
  unitPreTaxPaise: z.number().int().nonnegative(),
  unitDiscountPaise: z.number().int().nonnegative(),
  unitCgstPaise: z.number().int().nonnegative(),
  unitSgstPaise: z.number().int().nonnegative(),
  unitVatPaise: z.number().int().nonnegative(),
  claimStatus: z.enum(["AVAILABLE", "CLAIMED", "PAID"]),
  claimedByIntentId: z.string().nullable().optional(),
  claimExpiresAt: z.string().nullable().optional(),
});
export type ChairSplitUnitItem = z.infer<typeof ChairSplitUnitItemSchema>;

export const ChairSplitShareSummarySchema = z.object({
  intentId: z.string().min(1),
  shareIndex: z.number().int().positive(),
  totalShares: z.number().int().positive(),
  splitMode: ChairSplitModeSchema,
  method: z.string().min(1),
  amountPaise: z.number().int().nonnegative(),
  loyaltyAppliedPaise: z.number().int().nonnegative(),
  status: z.string().min(1),
  refundStatus: z.string().nullable().optional(),
  expiresAt: z.string().nullable().optional(),
  paymentUrl: z.string().nullable().optional(),
  upiUrl: z.string().nullable().optional(),
});
export type ChairSplitShareSummary = z.infer<typeof ChairSplitShareSummarySchema>;

export const ChairSplitBillStateSchema = z.object({
  splitSessionId: z.string().nullable().optional(),
  chairCode: z.string().min(1),
  splitEnabled: z.boolean(),
  payOnly: z.boolean(),
  splitMode: ChairSplitModeSchema,
  modeLocked: z.boolean(),
  totalShares: z.number().int().positive(),
  paidSharesCount: z.number().int().nonnegative(),
  grandTotalPaise: z.number().int().nonnegative(),
  paidPaise: z.number().int().nonnegative(),
  writeOffPaise: z.number().int().nonnegative(),
  remainingDuePaise: z.number().int().nonnegative(),
  availableToReservePaise: z.number().int().nonnegative(),
  pendingOnlinePaise: z.number().int().nonnegative(),
  pendingCashPaise: z.number().int().nonnegative(),
  suggestedEqualSharePaise: z.number().int().nonnegative(),
  overpaidCreditPaise: z.number().int().nonnegative(),
  heldItemCount: z.number().int().nonnegative(),
  splitJoinToken: z.string().nullable().optional(),
  orders: z.array(ChairSplitRoundOrderSchema),
  units: z.array(ChairSplitUnitItemSchema),
  shares: z.array(ChairSplitShareSummarySchema),
  settledTrackingToken: z.string().nullable().optional(),
});
export type ChairSplitBillStateResponse = z.infer<typeof ChairSplitBillStateSchema>;

export const ChairSplitSharePaymentSchema = z.object({
  intentId: z.string().min(1),
  splitSessionId: z.string().min(1),
  orderIds: z.array(z.string().min(1)),
  splitMode: ChairSplitModeSchema,
  shareIndex: z.number().int().positive(),
  totalShares: z.number().int().positive(),
  amountPaise: z.number().int().nonnegative(),
  loyaltyAppliedPaise: z.number().int().nonnegative(),
  currency: z.string().min(1),
  method: z.string().min(1),
  status: z.string().min(1),
  paymentUrl: z.string().nullable().optional(),
  upiUrl: z.string().nullable().optional(),
  providerTransactionId: z.string().nullable().optional(),
  expiresAt: z.string().min(1),
});
export type ChairSplitSharePaymentResponse = z.infer<typeof ChairSplitSharePaymentSchema>;
