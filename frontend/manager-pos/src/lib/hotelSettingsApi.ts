import { z } from "zod";
import { apiClient } from "./apiClient";

export const HOTEL_SETTINGS_KEY = ["pos", "hotel-settings"] as const;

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
});

export type HotelSettingsPatch = z.infer<typeof HotelSettingsPatchSchema>;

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
