import { z } from "zod";

export const PlatformHotelStatusSchema = z.enum([
  "ACTIVE",
  "INACTIVE",
  "SUSPENDED",
]);
export type PlatformHotelStatus = z.infer<typeof PlatformHotelStatusSchema>;

export const HotelBrandingSchema = z.object({
  matched: z.boolean(),
  hotelId: z.string().nullable().optional(),
  brand: z.string().min(1),
  headline: z.string().min(1),
  description: z.string().min(1),
  highlights: z.array(z.string()),
});
export type HotelBranding = z.infer<typeof HotelBrandingSchema>;

/**
 * Matches Spring Boot `HotelResponse` used by `/api/v1/platform/hotels` and `/api/v1/hotel`.
 */
export const PlatformHotelSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  currencyCode: z.string().length(3),
  timezone: z.string().min(1),
  dayCutoff: z.string().min(1),
  receiptDetails: z.record(z.string(), z.unknown()).nullable().optional(),
  status: PlatformHotelStatusSchema,
  createdAt: z.string().min(1),
  upiId: z.string().nullable().optional(),
  branding: HotelBrandingSchema.nullable().optional(),
  selfCheckoutEnabled: z.boolean().nullable().optional(),
});
export type PlatformHotel = z.infer<typeof PlatformHotelSchema>;

export const CreatePlatformHotelRequestSchema = z
  .object({
    hotelName: z.string().trim().min(1, "Hotel name is required").max(160),
    countryCode: z
      .string()
      .trim()
      .regex(/^[A-Za-z]{2}$/, "Country code must contain two letters"),
    stateCode: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9]{1,8}$/, "State code must contain 1 to 8 letters or digits"),
    currency: z.string().trim().length(3, "Currency must be a 3-letter ISO code"),
    timezone: z.string().trim().min(1, "Timezone is required"),
    dayCutoff: z.string().trim().min(1, "Day cutoff time is required"),
    receiptDetails: z.record(z.string(), z.unknown()).nullable().optional(),
    managerUsername: z
      .string()
      .trim()
      .email("Valid manager email is required")
      .max(254),
    managerPassword: z
      .string()
      .min(8, "Manager password must be at least 8 characters")
      .max(72),
  })
  .strict();
export type CreatePlatformHotelRequest = z.infer<
  typeof CreatePlatformHotelRequestSchema
>;

export const CreatePlatformHotelResponseSchema = z.object({
  hotelId: z.string().min(1),
  managerUserId: z.string().min(1),
  managerUsername: z.string().min(1),
});
export type CreatePlatformHotelResponse = z.infer<
  typeof CreatePlatformHotelResponseSchema
>;

export const PlatformHotelStatusRequestSchema = z
  .object({
    active: z.boolean(),
  })
  .strict();
export type PlatformHotelStatusRequest = z.infer<
  typeof PlatformHotelStatusRequestSchema
>;

export const TaxSlabSchema = z.object({
  id: z.string().min(1).nullable().optional(),
  name: z.string().trim().min(1).max(80),
  cgstRate: z.number().min(0).max(100),
  sgstRate: z.number().min(0).max(100),
  vatRate: z.number().min(0).max(100).nullable().optional(),
  isDefault: z.boolean().nullable().optional(),
});
export type TaxSlab = z.infer<typeof TaxSlabSchema>;

/**
 * Property-level tax, receipt, cutoff, and self-checkout configuration (Layer 2 Admin).
 */
export const HotelConfigSchema = z.object({
  hotelId: z.string().min(1).nullable().optional(),
  name: z.string().trim().min(1).max(160),
  currencyCode: z.string().trim().length(3),
  timezone: z.string().trim().min(1),
  dayCutoff: z.string().min(1),
  selfCheckoutEnabled: z.boolean(),
  qrOrderingEnabled: z.boolean().nullable().optional(),
  gstin: z.string().trim().max(32).nullable().optional(),
  upiId: z.string().trim().max(120).nullable().optional(),
  receiptHeader: z.string().trim().max(500).nullable().optional(),
  receiptFooter: z.string().trim().max(500).nullable().optional(),
  receiptDetails: z.record(z.string(), z.unknown()).nullable().optional(),
  taxSlabs: z.array(TaxSlabSchema).nullable().optional(),
  defaultCgstRate: z.number().min(0).max(100).nullable().optional(),
  defaultSgstRate: z.number().min(0).max(100).nullable().optional(),
  defaultVatRate: z.number().min(0).max(100).nullable().optional(),
  updatedAt: z.string().min(1).nullable().optional(),
});
export type HotelConfig = z.infer<typeof HotelConfigSchema>;

export const UpdateHotelConfigRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    currency: z.string().trim().length(3),
    timezone: z.string().trim().min(1),
    dayCutoff: z.string().min(1),
    selfCheckoutEnabled: z.boolean().optional(),
    qrOrderingEnabled: z.boolean().optional(),
    gstin: z.string().trim().max(32).nullable().optional(),
    upiId: z.string().trim().max(120).nullable().optional(),
    receiptHeader: z.string().trim().max(500).nullable().optional(),
    receiptFooter: z.string().trim().max(500).nullable().optional(),
    receiptDetails: z.record(z.string(), z.unknown()).nullable().optional(),
    taxSlabs: z.array(TaxSlabSchema).optional(),
  })
  .strict();
export type UpdateHotelConfigRequest = z.infer<
  typeof UpdateHotelConfigRequestSchema
>;

export const DeviceTypeSchema = z.enum([
  "POS_TERMINAL",
  "KITCHEN_DISPLAY",
  "PRINTER_BRIDGE",
  "TABLET",
]);
export type DeviceType = z.infer<typeof DeviceTypeSchema>;

export const BridgeHealthStatusSchema = z.enum([
  "ONLINE",
  "OFFLINE",
  "DEGRADED",
  "UNKNOWN",
]);
export type BridgeHealthStatus = z.infer<typeof BridgeHealthStatusSchema>;

export const PrinterHealthStatusSchema = z.enum([
  "PRINTER_READY",
  "PAPER_OUT",
  "PRINTER_OFFLINE",
  "PRINTING",
  "PRINT_ERROR",
  "UNKNOWN",
]);
export type PrinterHealthStatus = z.infer<typeof PrinterHealthStatusSchema>;

/**
 * Terminal & `urqr-bridge` WebSocket heartbeat contract (`POST /api/v1/devices/heartbeat` & Admin Layer 4).
 */
export const DeviceHeartbeatSchema = z.object({
  id: z.string().min(1).nullable().optional(),
  hotelId: z.string().min(1).nullable().optional(),
  deviceId: z.string().trim().min(1).max(128),
  terminalLabel: z.string().trim().min(1).max(120),
  deviceType: DeviceTypeSchema.nullable().optional(),
  bridgeOnline: z.boolean(),
  bridgeStatus: BridgeHealthStatusSchema.nullable().optional(),
  printerStatus: PrinterHealthStatusSchema.nullable().optional(),
  appVersion: z.string().max(64).nullable().optional(),
  latencyMs: z.number().int().nonnegative().nullable().optional(),
  lastSeenAt: z.string().min(1).nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).nullable().optional(),
});
export type DeviceHeartbeat = z.infer<typeof DeviceHeartbeatSchema>;

/**
 * Matches Spring Boot `AuditController.AuditDto` (`GET /api/v1/audit`).
 */
export const AuditRecordSchema = z.object({
  id: z.string().min(1),
  hotelId: z.string().min(1).nullable().optional(),
  userId: z.string().nullable().optional(),
  action: z.string().min(1),
  entity: z.string().min(1),
  entityId: z.string().nullable().optional(),
  oldValue: z.string().nullable().optional(),
  newValue: z.string().nullable().optional(),
  createdAt: z.string().min(1),
});
export type AuditRecord = z.infer<typeof AuditRecordSchema>;

/**
 * Matches Spring Boot `DailySalesController.FeedbackReport` (`GET /api/v1/reports/feedback`).
 */
export const FeedbackReportSchema = z.object({
  totalFeedback: z.number().int().nonnegative(),
  averageRating: z.number().min(0).max(5),
  ratingCounts: z.record(z.string(), z.number().int().nonnegative()),
  tagCounts: z.record(z.string(), z.number().int().nonnegative()),
  hotelId: z.string().nullable().optional(),
  allHotels: z.boolean().optional().default(false),
});
export type FeedbackReport = z.infer<typeof FeedbackReportSchema>;
