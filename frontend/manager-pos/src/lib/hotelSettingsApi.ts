import { z } from "zod";
import { apiClient } from "./apiClient";

export const HOTEL_SETTINGS_KEY = ["pos", "hotel-settings"] as const;

export const StationEtaSettingSchema = z.object({
  defaultPrepMinutes: z.coerce.number().int().min(1).max(180),
  concurrency: z.coerce.number().int().min(1).max(32),
});

export type StationEtaSetting = z.infer<typeof StationEtaSettingSchema>;

export const HappyHourRuleSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  discountType: z.enum(["PERCENT", "FLAT_AMOUNT", "FIXED_PRICE"]).default("PERCENT"),
  discountValue: z.coerce.number().nonnegative(),
  startTime: z.string().default("16:00"),
  endTime: z.string().default("19:00"),
  daysOfWeek: z.array(z.string()).default(["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"]),
  targetType: z.enum(["ALL", "CATEGORY", "ITEM"]).default("ALL"),
  targetIds: z.array(z.string()).default([]),
  maxQtyPerOrder: z.number().int().positive().nullable().optional(),
  active: z.boolean().default(true),
});

export type HappyHourRule = z.infer<typeof HappyHourRuleSchema>;

export const ScheduledMenuRuleSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  startTime: z.string().default("07:00"),
  endTime: z.string().default("11:00"),
  daysOfWeek: z.array(z.string()).default(["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"]),
  targetType: z.enum(["CATEGORY", "ITEM"]).default("CATEGORY"),
  targetIds: z.array(z.string()).default([]),
  active: z.boolean().default(true),
});

export type ScheduledMenuRule = z.infer<typeof ScheduledMenuRuleSchema>;

export const ComboChoiceOptionSchema = z.object({
  menuItemId: z.string().min(1),
  label: z.string().default(""),
  priceDeltaPaise: z.coerce.number().int().nonnegative().default(0),
});

export const ComboChoiceGroupSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  required: z.boolean().default(true),
  options: z.array(ComboChoiceOptionSchema).default([]),
});

export const ComboRuleSchema = z.object({
  comboItemId: z.string().min(1),
  requiredItemIds: z.array(z.string()).default([]),
  choiceGroups: z.array(ComboChoiceGroupSchema).default([]),
  discountType: z.enum(["NONE", "PERCENT", "FLAT_AMOUNT", "FIXED_PRICE"]).default("FIXED_PRICE"),
  discountValue: z.coerce.number().nonnegative(),
  maxQtyPerOrder: z.number().int().positive().nullable().optional(),
  active: z.boolean().default(true),
});

export type ComboRule = z.infer<typeof ComboRuleSchema>;

export const CouponRuleSchema = z.object({
  code: z.string().min(1),
  discountType: z.enum(["PERCENT", "FLAT_AMOUNT"]).default("FLAT_AMOUNT"),
  discountValue: z.coerce.number().nonnegative(),
  minSpendAmount: z.coerce.number().nonnegative().default(0),
  maxDiscountAmount: z.number().nonnegative().nullable().optional(),
  active: z.boolean().default(true),
});

export type CouponRule = z.infer<typeof CouponRuleSchema>;

export const PromoScheduleConfigSchema = z.object({
  happyHours: z.array(HappyHourRuleSchema).default([]),
  scheduledMenus: z.array(ScheduledMenuRuleSchema).default([]),
  combos: z.array(ComboRuleSchema).default([]),
  coupons: z.array(CouponRuleSchema).default([]),
});

export type PromoScheduleConfig = z.infer<typeof PromoScheduleConfigSchema>;

export const HotelSettingsSchema = z.object({
  hotelId: z.string().min(1),
  cgstRate: z.coerce.number().min(0).max(28),
  sgstRate: z.coerce.number().min(0).max(28),
  vatRate: z.coerce.number().min(0).max(28),
  receiptHeader: z.string().nullable().optional(),
  receiptFooter: z.string().nullable().optional(),
  selfCheckoutEnabled: z.boolean().default(false),
  payAtCounterEnabled: z.boolean().default(true),
  splitBillEnabled: z.boolean().default(true),
  liveEtaEnabled: z.boolean().default(true),
  etaStationDefaults: z.record(z.string(), StationEtaSettingSchema).optional().default({}),
  combosHappyHourEnabled: z.boolean().default(true),
  promoRules: PromoScheduleConfigSchema.optional(),
});

export type HotelSettings = z.infer<typeof HotelSettingsSchema>;

export const HotelSettingsPatchSchema = z.object({
  cgstRate: z.number().min(0).max(28).optional(),
  sgstRate: z.number().min(0).max(28).optional(),
  vatRate: z.number().min(0).max(28).optional(),
  receiptHeader: z.string().max(200).optional(),
  receiptFooter: z.string().max(200).optional(),
  selfCheckoutEnabled: z.boolean().optional(),
  payAtCounterEnabled: z.boolean().optional(),
  applyToAllItems: z.boolean().optional(),
  splitBillEnabled: z.boolean().optional(),
  liveEtaEnabled: z.boolean().optional(),
  etaStationDefaults: z.record(z.string(), StationEtaSettingSchema).optional(),
  combosHappyHourEnabled: z.boolean().optional(),
  promoRules: PromoScheduleConfigSchema.optional(),
});

export type HotelSettingsPatch = z.infer<typeof HotelSettingsPatchSchema>;

export const HotelPromosResponseSchema = z.object({
  combosHappyHourEnabled: z.boolean().default(true),
  promoRules: PromoScheduleConfigSchema,
});

export async function getHotelPromos(signal?: AbortSignal) {
  const response = await apiClient.get<unknown>("/hotel/promos", { signal });
  return HotelPromosResponseSchema.parse(response.data);
}

export async function getHotelSettings(
  hotelId: string,
  signal?: AbortSignal,
): Promise<HotelSettings> {
  const response = await apiClient.get<unknown>(
    `/hotel/${encodeURIComponent(hotelId)}`,
    { signal },
  );
  return HotelSettingsSchema.parse(response.data);
}

export async function updateHotelSettings(
  hotelId: string,
  patch: HotelSettingsPatch,
): Promise<HotelSettings> {
  const validated = HotelSettingsPatchSchema.parse(patch);
  const response = await apiClient.patch<unknown>(
    `/hotel/${encodeURIComponent(hotelId)}`,
    validated,
  );
  return HotelSettingsSchema.parse(response.data);
}
