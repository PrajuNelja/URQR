import { Link } from "@tanstack/react-router";
import { ArrowRight, ShoppingBag } from "lucide-react";
import { formatINR } from "../../lib/money";

export interface StitchStickyCartFooterProps {
  itemCount: number;
  totalPaise: number;
  previousOrdersTotalPaise?: number;
}

/**
 * Stitch sticky bottom cart bar matching Verdant Home pill theme while
 * displaying combined chair bill (previous active orders + current draft items).
 */
export function StitchStickyCartFooter({
  itemCount,
  totalPaise,
  previousOrdersTotalPaise = 0,
}: StitchStickyCartFooterProps) {
  if (itemCount <= 0) {
    return null;
  }

  const label = itemCount === 1 ? "1 item" : `${itemCount} items`;
  const combinedTotalPaise = totalPaise + Math.max(0, previousOrdersTotalPaise);

  return (
    <div
      data-testid="sticky-cart-bar"
      className="flex items-center justify-between gap-2 rounded-full bg-[var(--urqr-primary)] px-3.5 py-2 text-[var(--urqr-on-primary)] shadow-[var(--urqr-shadow-bar)]"
    >
      <div className="flex min-w-0 items-center gap-2.5 pl-1">
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15">
          <ShoppingBag className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 leading-tight">
          <p className="truncate text-[11px] font-medium opacity-90">
            {previousOrdersTotalPaise > 0
              ? `${label} · Incl. Kitchen Bill`
              : label}
          </p>
          <p
            data-testid="sticky-cart-total"
            className="mt-0.5 inline-flex max-w-full truncate rounded-[6px] bg-white/20 px-2 py-0.5 font-[var(--urqr-font-mono)] text-[13px] font-bold tabular-nums text-white"
          >
            {formatINR(combinedTotalPaise)}
          </p>
        </div>
      </div>

      <Link
        to="/cart"
        className="urqr-focus inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--urqr-surface)] px-4 py-2 text-[13px] font-semibold text-[var(--urqr-primary-active)] transition-colors hover:bg-[var(--urqr-surface-alt)]"
      >
        <span>View Order</span>
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </Link>
    </div>
  );
}
