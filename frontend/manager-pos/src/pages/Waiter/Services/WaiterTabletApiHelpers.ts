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
