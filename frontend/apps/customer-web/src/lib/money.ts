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
 * Returns the pre-tax item line subtotal (unit price x quantity) when available
 * so Menu, Cart, Order Tracking, and Receipt item rows always match Item Subtotal.
 */
export function getOrderLineBasePaise(item: {
  unitPricePaise: number;
  quantity: number;
  lineTotalPaise: number;
}): number {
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
