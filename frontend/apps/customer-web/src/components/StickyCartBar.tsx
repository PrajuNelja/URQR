import { Link } from "@tanstack/react-router";
import { ShoppingBag, ChevronRight } from "lucide-react";
import { formatINR } from "../lib/money";

export interface StickyCartBarProps {
  itemCount: number;
  totalPaise: number;
}

export function StickyCartBar({ itemCount, totalPaise }: StickyCartBarProps) {
  if (itemCount <= 0) {
    return null;
  }

  const label = itemCount === 1 ? "1 item" : `${itemCount} items`;

  return (
    <div
      data-testid="sticky-cart-bar"
      className="flex items-center justify-between gap-2 rounded-[var(--urqr-radius-lg)] bg-[var(--urqr-primary)] px-3.5 py-2.5 text-[var(--urqr-on-primary)] shadow-[var(--urqr-shadow-bar)]"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--urqr-radius-md)] bg-black/15">
          <ShoppingBag className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-medium opacity-90">{label}</p>
          <p className="truncate font-[var(--urqr-font-mono)] text-sm font-bold">
            {formatINR(totalPaise)}
          </p>
        </div>
      </div>

      <Link
        to="/cart"
        className="urqr-focus inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-[var(--urqr-radius-md)] bg-[var(--urqr-surface)] px-3.5 py-2 text-sm font-semibold text-[var(--urqr-primary-active)]"
      >
        <span>View Cart</span>
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </Link>
    </div>
  );
}
