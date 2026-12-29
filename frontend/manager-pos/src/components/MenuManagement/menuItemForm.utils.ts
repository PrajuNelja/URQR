import type { Category } from "@urqr/types";
import { parseINRToPaise } from "../../lib/money";

export const ALLOWED_GST_RATES = [0, 5, 12, 18] as const;
export type AllowedGstRate = (typeof ALLOWED_GST_RATES)[number];
export type ItemDietaryType = "ALL" | "VEG" | "NON_VEG";

export interface ItemFormCategory extends Partial<Category> {
  id?: string;
  name?: string;
}

export interface ItemAddonOptionInput {
  id?: string;
  name: string;
  priceDelta: number;
  available: boolean;
  sortOrder: number;
}

export interface ItemFormInitialValues {
  id?: string | number;
  name?: string;
  /** Existing price in integer paise */
  pricePaise?: number;
  /** Fallback price in integer paise if `pricePaise` is not provided */
  price?: number;
  gstPercent?: number;
  cgstRate?: number;
  sgstRate?: number;
  vatRate?: number;
  categoryId?: string;
  category?: string;
  dietaryType?: ItemDietaryType;
  kitchenStation?: string;
  prepTimeMinutes?: number | null;
  available?: boolean;
  discountPercent?: number;
  imageUrl?: string;
  addons?: Array<{
    id: string;
    name: string;
    priceDelta: number;
    available: boolean;
    sortOrder: number;
  }>;
}

export interface ItemFormSubmitPayload {
  name: string;
  pricePaise: number;
  gstPercent: AllowedGstRate;
  cgstRate?: number;
  sgstRate?: number;
  vatRate?: number;
  categoryId: string;
  dietaryType?: ItemDietaryType;
  kitchenStation?: string;
  prepTimeMinutes?: number;
  available: boolean;
  discountPercent: number;
  imageUrl?: string;
  imageFile?: File;
  removeImage?: boolean;
  addons?: ItemAddonOptionInput[];
}

/**
 * Converts integer paise to a clean INR string without floating-point arithmetic.
 * Example: 12550 -> "125.50"
 */
export function paiseToINRInput(paise: number): string {
  if (!Number.isSafeInteger(paise) || paise < 0) {
    return "";
  }
  const rupees = Math.trunc(paise / 100);
  const remainder = paise % 100;
  return `${rupees}.${String(remainder).padStart(2, "0")}`;
}

/**
 * Converts a user-entered INR string (up to 2 decimal places) into integer paise.
 * Delegates to `parseINRToPaise` to avoid floating-point precision errors.
 */
export function convertINRInputToPaise(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  return parseINRToPaise(trimmed);
}
