import { Link } from "@tanstack/react-router";
import { ArrowRight, ChefHat, Clock, CreditCard, Utensils } from "lucide-react";
import { formatINR, getOrderLineBasePaise } from "../../lib/money";
import { type ActiveTableOrderEntry } from "../../lib/useActiveTableOrders";

export interface StitchActiveOrdersCardProps {
  entries: ActiveTableOrderEntry[];
  showActions?: boolean;
}

const STATUS_BADGE_MAP: Record<string, string> = {
  QUEUED: "bg-[var(--urqr-surface-high)] text-[var(--urqr-text-secondary)]",
  PREPARING: "bg-[var(--urqr-success-bg)] text-[var(--urqr-on-success-container)]",
  READY: "bg-[var(--urqr-primary)] text-[var(--urqr-on-primary)]",
  SERVED: "bg-[var(--urqr-primary)] text-[var(--urqr-on-primary)]",
  CANCELLED: "bg-[var(--urqr-error-bg)] text-[var(--urqr-error)]",
};

/**
 * Displays active kitchen orders already placed at the current table inside Your Order
 * so adding more items never hides previously ordered dishes.
 */
export function StitchActiveOrdersCard({
  entries,
  showActions = true,
}: StitchActiveOrdersCardProps) {
  if (entries.length === 0) return null;

  const primary = entries[0];
  const combinedTotalPaise = entries.reduce(
    (sum, entry) => sum + entry.order.totalPaise,
    0,
  );
  const totalOrderedCount = entries.reduce(
    (sum, entry) =>
      sum + entry.order.items.reduce((acc, item) => acc + item.quantity, 0),
    0,
  );

  return (
    <section
      data-testid="active-table-orders-card"
      aria-label="Already ordered items on table"
      className="flex flex-col gap-2.5 rounded-[16px] border border-[var(--urqr-success-border)] bg-[var(--urqr-surface)] p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--urqr-success-bg)] text-[var(--urqr-primary)]">
            <ChefHat className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate font-[var(--urqr-font-display)] text-[13px] font-bold text-[var(--urqr-text)]">
              Already Ordered ({totalOrderedCount}{" "}
              {totalOrderedCount === 1 ? "item" : "items"})
            </h2>
            <p className="truncate text-[11px] text-[var(--urqr-text-muted)]">
              In kitchen · #{primary.order.orderNumber}
              {entries.length > 1 ? ` +${entries.length - 1} more` : ""}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {!showActions ? (
            <Link
              to="/order/$orderId"
              params={{ orderId: primary.order.orderId }}
              search={{ token: primary.trackingToken }}
              className="urqr-focus inline-flex items-center gap-1 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-2.5 py-1 text-[11px] font-semibold text-[var(--urqr-primary-active)] transition-colors hover:bg-[var(--urqr-surface-container)]"
            >
              <span>Track</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          ) : null}
          <span className="rounded-[8px] border border-[var(--urqr-success-border)] bg-[var(--urqr-success-bg)]/70 px-2 py-0.5 font-[var(--urqr-font-mono)] text-[12px] font-bold tabular-nums text-[var(--urqr-primary-active)]">
            {formatINR(combinedTotalPaise)}
          </span>
        </div>
      </div>

      <ul className="flex flex-col gap-1.5 border-t border-dashed border-[var(--urqr-border)] pt-2">
        {entries.flatMap((entry) =>
          entry.order.items.map((item, idx) => {
            const itemStatus = item.kitchenStatus ?? entry.order.kitchenStatus;
            return (
              <li
                key={`${entry.order.orderId}-${item.id ?? item.menuItemId}-${idx}`}
                className="flex items-center justify-between gap-2 text-[12px]"
              >
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  <Utensils
                    className="h-3 w-3 shrink-0 text-[var(--urqr-primary)]"
                    aria-hidden="true"
                  />
                  <span className="inline-flex h-4 min-w-[20px] shrink-0 items-center justify-center rounded bg-[var(--urqr-surface-alt)] px-1 font-[var(--urqr-font-mono)] text-[10px] font-bold tabular-nums text-[var(--urqr-text)]">
                    {item.quantity}×
                  </span>
                  <span className="truncate font-medium text-[var(--urqr-text)]">
                    {item.name}
                  </span>
                </div>

                <div className="grid w-[9.125rem] shrink-0 grid-cols-[4.5rem_4.25rem] items-center gap-1.5">
                  <span
                    className={`inline-flex w-[4.5rem] shrink-0 justify-center whitespace-nowrap rounded-full px-1.5 py-0.5 text-center text-[10px] font-semibold leading-none ${
                      STATUS_BADGE_MAP[itemStatus] ??
                      "bg-[var(--urqr-surface-high)] text-[var(--urqr-text-muted)]"
                    }`}
                  >
                    {itemStatus}
                  </span>
                  <span className="w-full text-right font-[var(--urqr-font-mono)] text-[11px] font-semibold tabular-nums text-[var(--urqr-text)]">
                    {formatINR(getOrderLineBasePaise(item))}
                  </span>
                </div>
              </li>
            );
          }),
        )}
      </ul>

      {showActions ? (
        <div className="flex items-center gap-2 border-t border-[var(--urqr-border)] pt-2.5">
          <Link
            to="/order/$orderId"
            params={{ orderId: primary.order.orderId }}
            search={{ token: primary.trackingToken }}
            className="urqr-focus inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-3 py-2 text-[12px] font-semibold text-[var(--urqr-text)] transition-colors hover:bg-[var(--urqr-surface-container)]"
          >
            <Clock className="h-3.5 w-3.5 text-[var(--urqr-primary)]" aria-hidden="true" />
            <span>Track</span>
          </Link>
          <Link
            to="/order/$orderId/payment"
            params={{ orderId: primary.order.orderId }}
            search={{ token: primary.trackingToken }}
            className="urqr-focus inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--urqr-primary)] px-3 py-2 text-[12px] font-semibold text-[var(--urqr-on-primary)] transition-colors hover:bg-[var(--urqr-primary-active)]"
          >
            <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Pay</span>
          </Link>
        </div>
      ) : null}
    </section>
  );
}
