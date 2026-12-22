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

export type CustomerBillSettlementMode = "CASH" | "UPI" | "CARD";

export interface CustomerBillCallMeta {
  isBillSettlement: boolean;
  requestedMode: CustomerBillSettlementMode | null;
  modeLabel: string;
  badgeLabel: string;
  floorPillLabel: string;
  headline: string;
  orderBannerTitle: string;
  bottomBtnLabel: string;
  pendingServeLabel: string;
  ctaLabel: string;
  customerModeHint: string;
  paymentConfirmLabel: (
    formattedTotal: string,
    activeMode?: CustomerBillSettlementMode,
  ) => string;
  accentBgClass: string;
  floorCardClass: string;
  floorIconClass: string;
  softBorderBgClass: string;
  innerBoxClass: string;
  titleTextClass: string;
  pillClass: string;
  buttonClass: string;
  confirmButtonClass: string;
  outlineBtnClass: string;
}

/**
 * Parses an optional customer-requested settlement mode (`CASH` | `UPI` | `CARD`) from a
 * `BILL_SETTLEMENT` service call message. Returns `null` for face-to-face "Pay via Waiter"
 * notifications where the waiter asks and selects Cash/UPI/Card directly at the chair.
 */
export function parseBillSettlementMode(
  message?: string | null,
): CustomerBillSettlementMode | null {
  const clean = (message ?? "").trim();
  if (!clean) return null;
  if (/^\s*UPI\b/i.test(clean) || /\bUPI\s+Settlement\b/i.test(clean)) {
    return "UPI";
  }
  if (/^\s*CARD\b/i.test(clean) || /\bCard\s+Settlement\b/i.test(clean)) {
    return "CARD";
  }
  if (
    /^\s*CASH\b/i.test(clean) ||
    /\bCash\s+Settlement\b/i.test(clean) ||
    /\bpay\s+bill\s+by\s+Cash\b/i.test(clean)
  ) {
    return "CASH";
  }
  return null;
}

function formatModeTitle(mode: CustomerBillSettlementMode): string {
  return mode === "UPI" ? "UPI" : mode === "CARD" ? "Card" : "Cash";
}

/**
 * Returns unified display labels and mode-specific Tailwind theme classes for Waiter Tablet & Mobile
 * customer calls and settlement panels.
 */
export function getCustomerBillCallMeta(
  call?: { requestType?: "WAITER_CALL" | "BILL_SETTLEMENT" | null; message?: string | null } | null,
): CustomerBillCallMeta {
  const isBillMessage = Boolean(
    call?.message && /\b(Pay via Waiter|Settlement Requested)\b/i.test(call.message),
  );
  const isBillSettlement =
    call?.requestType === "BILL_SETTLEMENT" || isBillMessage;
  const requestedMode = isBillSettlement ? parseBillSettlementMode(call?.message) : null;

  if (!isBillSettlement) {
    return {
      isBillSettlement: false,
      requestedMode: null,
      modeLabel: "Assistance",
      badgeLabel: "CALLING",
      floorPillLabel: "CALL",
      headline: "Customer Assistance",
      orderBannerTitle: "Customer Waiting for Your Response",
      bottomBtnLabel: "Payment",
      pendingServeLabel: "Payment Pending",
      ctaLabel: "Open Chair",
      customerModeHint: "Customer is waiting for your response / payment option.",
      paymentConfirmLabel: (formattedTotal, activeMode) =>
        activeMode === "CARD"
          ? `Confirm & Approve Card Payment (${formattedTotal})`
          : activeMode === "UPI"
            ? `Confirm UPI Received (${formattedTotal})`
            : activeMode === "CASH"
              ? `Confirm Cash Payment (${formattedTotal})`
              : `Complete Payment (${formattedTotal})`,
      accentBgClass: "bg-[#D97706]",
      floorCardClass: "border-[#D97706] bg-[#FEF6E7]/40 dark:bg-[#3A2B18]/30",
      floorIconClass: "text-[#D97706]",
      softBorderBgClass: "border-[#D97706]/80 bg-[#FEF6E7]/35",
      innerBoxClass:
        "border-[#F3D9A4] bg-[#FEF6E7]/75 dark:bg-[#3A2B18]/45 dark:border-[#8A5634]/60",
      titleTextClass: "text-[#92400E] dark:text-[#F3D9A4]",
      pillClass: "bg-[#FEF6E7] text-[#B45309] border-[#F3D9A4]",
      buttonClass: "bg-[#D97706] hover:bg-[#B45309] text-[#FFFDF9]",
      confirmButtonClass: "!bg-[#2A7B46] hover:!bg-[#23663A] !border-[#2A7B46]",
      outlineBtnClass: "bg-[#D97706] hover:bg-[#B45309] text-[#FFFDF9]",
    };
  }

  if (requestedMode === "UPI") {
    return {
      isBillSettlement: true,
      requestedMode: "UPI",
      modeLabel: "UPI",
      badgeLabel: "SETTLE BILL • UPI",
      floorPillLabel: "BILL • UPI",
      headline: "UPI Settlement Requested",
      orderBannerTitle: "Settle UPI Bill Request",
      bottomBtnLabel: "Settle UPI Bill",
      pendingServeLabel: "UPI Request • Pending Serve",
      ctaLabel: "Settle Bill (UPI)",
      customerModeHint:
        "Customer requested UPI payment — show store UPI QR at the chair & confirm once received.",
      paymentConfirmLabel: (formattedTotal) =>
        `Confirm UPI Received (${formattedTotal})`,
      accentBgClass: "bg-[#2563EB]",
      floorCardClass: "border-[#2563EB] bg-[#EFF6FF]/45 dark:bg-[#1E293B]/35",
      floorIconClass: "text-[#2563EB]",
      softBorderBgClass: "border-[#2563EB]/80 bg-[#EFF6FF]/45",
      innerBoxClass:
        "border-[#BFDBFE] bg-[#EFF6FF]/80 dark:bg-[#1E293B]/55 dark:border-[#3B82F6]/45",
      titleTextClass: "text-[#1E40AF] dark:text-[#93C5FD]",
      pillClass: "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]",
      buttonClass: "bg-[#2563EB] hover:bg-[#1D4ED8] text-[#FFFDF9]",
      confirmButtonClass: "!bg-[#2563EB] hover:!bg-[#1D4ED8] !border-[#2563EB]",
      outlineBtnClass:
        "bg-[#FFFDF9] hover:bg-[#EFF6FF] text-[#1E40AF] border border-[#BFDBFE]",
    };
  }

  if (requestedMode === "CARD") {
    return {
      isBillSettlement: true,
      requestedMode: "CARD",
      modeLabel: "Card",
      badgeLabel: "SETTLE BILL • CARD",
      floorPillLabel: "BILL • CARD",
      headline: "Card Settlement Requested",
      orderBannerTitle: "Settle Card Bill Request",
      bottomBtnLabel: "Settle Card Bill",
      pendingServeLabel: "Card Request • Pending Serve",
      ctaLabel: "Settle Bill (Card)",
      customerModeHint:
        "Customer requested Card payment — take POS card machine to the chair & confirm after approval.",
      paymentConfirmLabel: (formattedTotal) =>
        `Confirm & Approve Card Payment (${formattedTotal})`,
      accentBgClass: "bg-[#6D28D9]",
      floorCardClass: "border-[#6D28D9] bg-[#F5F3FF]/45 dark:bg-[#2E1065]/30",
      floorIconClass: "text-[#6D28D9]",
      softBorderBgClass: "border-[#6D28D9]/80 bg-[#F5F3FF]/45",
      innerBoxClass:
        "border-[#DDD6FE] bg-[#F5F3FF]/80 dark:bg-[#2E1065]/40 dark:border-[#8B5CF6]/45",
      titleTextClass: "text-[#5B21B6] dark:text-[#C4B5FD]",
      pillClass: "bg-[#F5F3FF] text-[#5B21B6] border-[#DDD6FE]",
      buttonClass: "bg-[#6D28D9] hover:bg-[#5B21B6] text-[#FFFDF9]",
      confirmButtonClass: "!bg-[#6D28D9] hover:!bg-[#5B21B6] !border-[#6D28D9]",
      outlineBtnClass:
        "bg-[#FFFDF9] hover:bg-[#F5F3FF] text-[#5B21B6] border border-[#DDD6FE]",
    };
  }

  if (requestedMode === "CASH") {
    return {
      isBillSettlement: true,
      requestedMode: "CASH",
      modeLabel: "Cash",
      badgeLabel: "SETTLE BILL",
      floorPillLabel: "PAY BILL",
      headline: "Bill Settlement Requested",
      orderBannerTitle: "Settle Bill Request",
      bottomBtnLabel: "Settle Bill",
      pendingServeLabel: "Bill Requested • Pending Serve",
      ctaLabel: "Settle Bill",
      customerModeHint:
        "Confirm Cash, UPI, or Card settlement at the chair below.",
      paymentConfirmLabel: (formattedTotal, activeMode = "CASH") =>
        activeMode === "CARD"
          ? `Confirm & Approve Card Payment (${formattedTotal})`
          : activeMode === "UPI"
            ? `Confirm UPI Received (${formattedTotal})`
            : `Confirm Cash Payment (${formattedTotal})`,
      accentBgClass: "bg-[#D97706]",
      floorCardClass: "border-[#D97706] bg-[#FEF6E7]/40 dark:bg-[#3A2B18]/30",
      floorIconClass: "text-[#D97706]",
      softBorderBgClass: "border-[#D97706]/80 bg-[#FEF6E7]/35",
      innerBoxClass:
        "border-[#F3D9A4] bg-[#FEF6E7]/75 dark:bg-[#3A2B18]/45 dark:border-[#8A5634]/60",
      titleTextClass: "text-[#92400E] dark:text-[#F3D9A4]",
      pillClass: "bg-[#FEF6E7] text-[#B45309] border-[#F3D9A4]",
      buttonClass: "bg-[#D97706] hover:bg-[#B45309] text-[#FFFDF9]",
      confirmButtonClass: "!bg-[#D97706] hover:!bg-[#B45309] !border-[#D97706]",
      outlineBtnClass:
        "bg-[#FFFDF9] hover:bg-[#FAF3E6] text-[#92400E] border border-[#F3D9A4]",
    };
  }

  return {
    isBillSettlement: true,
    requestedMode: null,
    modeLabel: "Cash / UPI / Card",
    badgeLabel: "PAY VIA WAITER",
    floorPillLabel: "PAY BILL",
    headline: "Pay via Waiter Requested",
    orderBannerTitle: "Customer Waiting for Response · Pay via Waiter",
    bottomBtnLabel: "Settle Bill",
    pendingServeLabel: "Bill Requested • Pending Serve",
    ctaLabel: "Settle Bill",
    customerModeHint:
      "Customer is waiting for your response / payment option — confirm Cash, UPI, or Card face-to-face at the chair below.",
    paymentConfirmLabel: (formattedTotal, activeMode = "CASH") =>
      activeMode === "CARD"
        ? `Confirm & Approve Card Payment (${formattedTotal})`
        : activeMode === "CASH"
          ? `Confirm Cash Payment (${formattedTotal})`
          : `Confirm ${formatModeTitle(activeMode)} Received (${formattedTotal})`,
    accentBgClass: "bg-[#D97706]",
    floorCardClass: "border-[#D97706] bg-[#FEF6E7]/40 dark:bg-[#3A2B18]/30",
    floorIconClass: "text-[#D97706]",
    softBorderBgClass: "border-[#D97706]/80 bg-[#FEF6E7]/35",
    innerBoxClass:
      "border-[#F3D9A4] bg-[#FEF6E7]/75 dark:bg-[#3A2B18]/45 dark:border-[#8A5634]/60",
    titleTextClass: "text-[#92400E] dark:text-[#F3D9A4]",
    pillClass: "bg-[#FEF6E7] text-[#B45309] border-[#F3D9A4]",
    buttonClass: "bg-[#D97706] hover:bg-[#B45309] text-[#FFFDF9]",
    confirmButtonClass: "!bg-[#D97706] hover:!bg-[#B45309] !border-[#D97706]",
    outlineBtnClass:
      "bg-[#FFFDF9] hover:bg-[#FAF3E6] text-[#92400E] border border-[#F3D9A4]",
  };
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
