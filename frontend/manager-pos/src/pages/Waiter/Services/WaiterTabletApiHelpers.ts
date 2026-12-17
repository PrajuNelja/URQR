import axios from "axios";
import { z } from "zod";

import type { OrderLineView } from "../../Table_Management/Types/Orders";
import type { WaiterOrderLineInput } from "../Types/waiterTablet.types";

export function extractWaiterApiErrorMessage(
  error: unknown,
  fallback = "Unable to complete request. Please try again.",
): string {
  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    const path = issue?.path?.length ? `${issue.path.join(".")}: ` : "";
    return issue ? `Invalid server response (${path}${issue.message}).` : fallback;
  }
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as
      | { message?: unknown; detail?: unknown; error?: unknown }
      | undefined;
    for (const key of ["message", "detail", "error"] as const) {
      const candidate = data?.[key];
      if (typeof candidate === "string" && candidate.trim().length > 0) {
        return candidate.trim();
      }
    }
    if (error.response?.status === 401) {
      return "Session expired. Please sign in again.";
    }
    if (error.response?.status === 403) {
      return "You do not have permission to perform this action.";
    }
    if (error.response?.status === 409) {
      return "Order state changed on the server. Refreshing latest table status.";
    }
  }
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message.trim();
  }
  return fallback;
}

export function mergeOrderLineItems(
  existingLines: ReadonlyArray<Pick<OrderLineView, "menuItemId" | "quantity">>,
  addedQuantities: Record<string, number>,
): WaiterOrderLineInput[] {
  const merged = new Map<string, number>();

  for (const line of existingLines) {
    const id = line.menuItemId?.trim();
    if (!id || line.quantity <= 0) continue;
    merged.set(id, Math.min(999, (merged.get(id) ?? 0) + line.quantity));
  }

  for (const [rawId, rawQty] of Object.entries(addedQuantities)) {
    const id = rawId.trim();
    if (!id || !Number.isInteger(rawQty) || rawQty <= 0) continue;
    merged.set(id, Math.min(999, (merged.get(id) ?? 0) + rawQty));
  }

  return Array.from(merged.entries()).map(([menuItemId, quantity]) => ({
    menuItemId,
    quantity,
  }));
}

export interface AddonCountPriceItem {
  id: string;
  name: string;
  priceDelta: number;
}

/**
 * Sanitizes per-addon counts so each count stays within `[0, itemQuantity]`.
 */
export function normalizeAddonCounts(
  addonCounts: Record<string, number> | undefined,
  itemQuantity: number,
): Record<string, number> {
  if (!addonCounts || itemQuantity <= 0) return {};
  const maxQty = Math.min(999, Math.max(0, Math.floor(itemQuantity)));
  const clean: Record<string, number> = {};
  for (const [rawId, rawCount] of Object.entries(addonCounts)) {
    const id = rawId.trim();
    if (!id || !Number.isFinite(rawCount)) continue;
    const clamped = Math.min(maxQty, Math.max(0, Math.floor(rawCount)));
    if (clamped > 0) {
      clean[id] = clamped;
    }
  }
  return clean;
}

/**
 * Calculates total add-on surcharge across all units for one item line
 * (e.g., 5 Biryanis with 4 Sherva adds `4 * priceDelta`, not `5 * priceDelta`).
 */
export function calculateAddonTotalDelta(
  addons: ReadonlyArray<AddonCountPriceItem>,
  itemQuantity: number,
  addonCounts: Record<string, number> | undefined,
): number {
  const normalized = normalizeAddonCounts(addonCounts, itemQuantity);
  let total = 0;
  for (const addon of addons) {
    const count = normalized[addon.id] ?? 0;
    if (count > 0) {
      total += addon.priceDelta * count;
    }
  }
  return total;
}

/**
 * Expands a menu item + per-addon counts into exact backend `WaiterOrderLineInput[]`.
 * When all selected add-ons match `quantity` (or `quantity === 1`), emits a single line.
 * When a subset of units has an add-on (e.g., 5 Biryanis + 4 Sherva), emits
 * `{ quantity: 4, addonIds: ["sherva"] }` and `{ quantity: 1 }` so billing & KOT stay exact.
 */
export function expandOrderItemsWithAddonCounts(
  menuItemId: string,
  itemQuantity: number,
  addonCounts: Record<string, number> | undefined,
  notes?: string,
): WaiterOrderLineInput[] {
  const qty = Math.min(999, Math.max(0, Math.floor(itemQuantity)));
  if (qty <= 0) return [];
  const cleanNote = notes?.trim().slice(0, 500);
  const withNote = (line: WaiterOrderLineInput): WaiterOrderLineInput =>
    cleanNote ? { ...line, notes: cleanNote } : line;

  const normalized = normalizeAddonCounts(addonCounts, qty);
  const activeAddons = Object.entries(normalized).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  if (activeAddons.length === 0) {
    return [withNote({ menuItemId, quantity: qty })];
  }

  const allMatchItemQty = activeAddons.every(([, count]) => count === qty);
  if (allMatchItemQty) {
    return [
      withNote({
        menuItemId,
        quantity: qty,
        addonIds: activeAddons.map(([id]) => id),
      }),
    ];
  }

  const grouped = new Map<string, { quantity: number; addonIds: string[] }>();
  for (let unit = 1; unit <= qty; unit += 1) {
    const unitAddons = activeAddons
      .filter(([, count]) => count >= unit)
      .map(([id]) => id);
    const key = unitAddons.join(",");
    const existing = grouped.get(key);
    if (existing) {
      existing.quantity += 1;
    } else {
      grouped.set(key, { quantity: 1, addonIds: unitAddons });
    }
  }

  return Array.from(grouped.values()).map((group) =>
    withNote(group.addonIds.length > 0
      ? { menuItemId, quantity: group.quantity, addonIds: group.addonIds }
      : { menuItemId, quantity: group.quantity }),
  );
}

/** Formats concise add-on labels showing partial counts (e.g., `4× Sherva`). */
export function formatAddonCountsSummary(
  addons: ReadonlyArray<AddonCountPriceItem>,
  itemQuantity: number,
  addonCounts: Record<string, number> | undefined,
): string {
  const normalized = normalizeAddonCounts(addonCounts, itemQuantity);
  const parts: string[] = [];
  for (const addon of addons) {
    const count = normalized[addon.id] ?? 0;
    if (count <= 0) continue;
    parts.push(itemQuantity > 1 && count < itemQuantity ? `${count}× ${addon.name}` : addon.name);
  }
  return parts.join(", ");
}
