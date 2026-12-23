const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Formats an integer amount in paise as Indian Rupee currency (e.g. 22000 -> "₹220.00").
 */
export function formatINR(paise: number): string {
  const safePaise = Number.isFinite(paise) ? paise : 0;
  return inrFormatter.format(safePaise / 100);
}

/**
 * Computes tax/fee in integer paise using exact basis-point HALF_UP rounding
 * to match backend `BigDecimal` line calculations without IEEE-754 drift.
 */
export function computeRatePaise(basePaise: number, ratePercent: number): number {
  if (
    !Number.isFinite(basePaise) ||
    !Number.isFinite(ratePercent) ||
    basePaise <= 0 ||
    ratePercent <= 0
  ) {
    return 0;
  }

  const safeBase = Math.round(basePaise);
  const rateBps = Math.round(ratePercent * 100);
  return Math.floor((safeBase * rateBps + 5000) / 10000);
}

/**
 * Formats CGST/SGST label dynamically when a uniform GST slab matches the taxable total,
 * avoiding a wrong hardcoded rate label on 12%/18%/mixed-rate dishes.
 */
export function formatGstRateLabel(
  prefix: "CGST" | "SGST",
  taxPaise: number,
  taxablePaise: number,
): string {
  if (!Number.isFinite(taxPaise) || !Number.isFinite(taxablePaise) || taxPaise <= 0 || taxablePaise <= 0) {
    return prefix;
  }
  const halfRates = [0.5, 1.5, 2.5, 6, 9, 14];
  for (const rate of halfRates) {
    if (Math.abs(computeRatePaise(taxablePaise, rate) - taxPaise) <= 2) {
      return `${prefix} (${rate}%)`;
    }
  }
  return prefix;
}

/**
 * Returns the gross pre-tax item line subtotal (base + add-ons x quantity) when server
 * item breakdown fields are present, falling back cleanly for legacy payloads.
 */
export function getOrderLineBasePaise(item: {
  unitPricePaise: number;
  quantity: number;
  lineTotalPaise: number;
  preTaxTotalPaise?: number | null;
  discountPaise?: number | null;
  cgstPaise?: number | null;
  sgstPaise?: number | null;
  vatPaise?: number | null;
}): number {
  if (typeof item.preTaxTotalPaise === "number" && Number.isFinite(item.preTaxTotalPaise)) {
    return Math.max(0, item.preTaxTotalPaise + (item.discountPaise ?? 0));
  }
  if (
    typeof item.cgstPaise === "number" ||
    typeof item.sgstPaise === "number" ||
    typeof item.vatPaise === "number"
  ) {
    return Math.max(
      0,
      item.lineTotalPaise -
        (item.cgstPaise ?? 0) -
        (item.sgstPaise ?? 0) -
        (item.vatPaise ?? 0) +
        (item.discountPaise ?? 0),
    );
  }
  if (item.unitPricePaise > 0 && item.quantity > 0) {
    return item.unitPricePaise * item.quantity;
  }
  return item.lineTotalPaise;
}

/**
 * Returns true strictly when the backend has recorded settlement (`PAID` / `CLOSED`).
 */
export function isOrderSettledPaid(
  order?: { paymentStatus?: string | null; status?: string | null } | null,
): boolean {
  if (!order) return false;
  if (order.paymentStatus) {
    return order.paymentStatus.toUpperCase() === "PAID";
  }
  return order.status?.toUpperCase() === "CLOSED";
}

/**
 * Sorts customer chair orders chronologically oldest-first so Round 1 / Order 1
 * is always the first order placed and subsequent rounds follow in exact order.
 */
export function compareOrdersChronologically(
  a: { createdAt?: string | null; orderNumber?: string | null; orderId: string },
  b: { createdAt?: string | null; orderNumber?: string | null; orderId: string },
): number {
  const ta = a.createdAt ? Date.parse(a.createdAt) : NaN;
  const tb = b.createdAt ? Date.parse(b.createdAt) : NaN;
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) {
    return ta - tb;
  }
  const numCmp = (a.orderNumber ?? a.orderId).localeCompare(
    b.orderNumber ?? b.orderId,
    undefined,
    { numeric: true, sensitivity: "base" },
  );
  return numCmp !== 0 ? numCmp : a.orderId.localeCompare(b.orderId);
}
