import { useState } from "react";

import { evaluateKitchenTimer } from "../Hooks/kitchenTimer";
import {
  NEXT_KITCHEN_STATUS,
  type KitchenDisplayTicket,
  type KitchenStatus,
  type KitchenTimerSeverity,
} from "../Hooks/kitchenTypes";

export interface KitchenTicketCardProps {
  ticket: KitchenDisplayTicket;
  nowMs: number;
  onTransition?: (ticketId: string, nextStatus: KitchenStatus) => void;
  isUpdating?: boolean;
}

const TIMER_BADGE_CLASSES: Record<KitchenTimerSeverity, string> = {
  green:
    "bg-[var(--color-success-bg)] text-[var(--color-success)] border-[var(--color-pos-stock-in-border)]",
  amber:
    "bg-[var(--color-warning-bg)] text-[var(--color-warning-text)] border-[var(--color-warning)]",
  red: "bg-[var(--color-error-bg)] text-[var(--color-error)] border-[var(--color-error)]",
};

const ACTION_LABELS: Partial<Record<KitchenStatus, string>> = {
  QUEUED: "Start Preparing",
  PREPARING: "Mark Ready",
  READY: "Done",
};

/**
 * Kitchen Display ticket card using `theme.css` CSS tokens:
 * - Quantity (`2x`, `1x`, `3x`) beside each item
 * - Add-ons rendered below each item
 * - 48px+ touch action buttons (`Start Preparing`, `Mark Ready`, `Done`)
 */
export function KitchenTicketCard({
  ticket,
  nowMs,
  onTransition,
  isUpdating = false,
}: KitchenTicketCardProps) {
  const [checkedItemKeys, setCheckedItemKeys] = useState<string[]>([]);
  const timer = evaluateKitchenTimer(ticket.createdAt, nowMs);
  const nextStatus = NEXT_KITCHEN_STATUS[ticket.kitchenStatus];
  const actionLabel = ACTION_LABELS[ticket.kitchenStatus];

  const toggleItemChecked = (itemKey: string) => {
    setCheckedItemKeys((prev) =>
      prev.includes(itemKey)
        ? prev.filter((k) => k !== itemKey)
        : [...prev, itemKey],
    );
  };

  return (
    <article
      data-testid={`kitchen-ticket-${ticket.id}`}
      className="flex flex-col gap-3 p-4 border bg-[var(--color-surface)] border-[var(--color-border)] text-[var(--color-text)] rounded-[var(--radius-xl)] shadow-[var(--shadow-sm)]"
    >
      {/* Ticket Header: Order # + Table + Timer Pill */}
      <header className="flex items-start justify-between gap-2 pb-2 border-b border-[var(--color-border)]">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-bold tracking-tight text-[var(--color-text)] truncate">
              #{ticket.orderNumber}
            </h3>
            {ticket.urgent && (
              <span className="px-2 py-0.5 text-xs font-bold uppercase bg-[var(--color-error-bg)] text-[var(--color-error)] rounded-[var(--radius-pill)]">
                Urgent
              </span>
            )}
          </div>
          {ticket.tableNumber && (
            <p className="text-xs font-medium text-[var(--color-text-secondary)] mt-0.5">
              {ticket.tableNumber}
            </p>
          )}
        </div>

        <span
          data-testid={`kitchen-timer-${ticket.id}`}
          data-severity={timer.severity}
          aria-label={`Elapsed time ${timer.formatted}, ${timer.statusLabel}`}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-sm font-mono font-bold border rounded-[var(--radius-pill)] shrink-0 ${TIMER_BADGE_CLASSES[timer.severity]}`}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="w-4 h-4 shrink-0"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="12" cy="12" r="10" />
            <polyline points="12 6 12 12 16 14" />
          </svg>
          {timer.formatted}
        </span>
      </header>

      {/* Ticket Line Items: Quantity beside item + Add-ons below each item */}
      <ul className="flex flex-col gap-2">
        {ticket.items.map((item, idx) => {
          const itemKey = item.id ?? `${ticket.id}-${item.name}-${idx}`;
          const isItemChecked = checkedItemKeys.includes(itemKey);

          return (
            <li
              key={itemKey}
              data-testid={`kitchen-item-${itemKey}`}
              className="flex flex-col gap-1 border border-[var(--color-border)] bg-[var(--color-surface-alt)] rounded-[var(--radius-lg)] px-3 py-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span
                    data-testid={`kitchen-item-qty-${itemKey}`}
                    className="inline-flex items-center justify-center min-w-[34px] h-7 px-2 font-mono text-sm font-bold bg-[var(--color-surface)] border border-[var(--color-border)] text-[var(--color-primary-dark)] rounded-[var(--radius-md)] shrink-0"
                  >
                    {item.quantity}x
                  </span>
                  <span
                    className={`text-sm font-semibold text-[var(--color-text)] truncate ${isItemChecked ? "line-through opacity-60" : ""}`}
                  >
                    {item.name}
                  </span>
                </div>

                <button
                  type="button"
                  aria-pressed={isItemChecked}
                  aria-label={`Mark ${item.name} prepped`}
                  onClick={() => toggleItemChecked(itemKey)}
                  className={`min-h-[48px] min-w-[48px] px-2.5 text-xs font-bold border rounded-[var(--radius-btn)] transition-colors cursor-pointer shrink-0 ${
                    isItemChecked
                      ? "bg-[var(--color-success-bg)] border-[var(--color-pos-stock-in-border)] text-[var(--color-success)]"
                      : "bg-[var(--color-surface)] border-[var(--color-border)] text-[var(--color-text-secondary)] hover:border-[var(--color-primary)]"
                  }`}
                >
                  {isItemChecked ? "Prepped" : "Check"}
                </button>
              </div>

              {/* Add-ons placed directly below each item */}
              {item.addons && item.addons.length > 0 && (
                <ul
                  data-testid={`kitchen-item-addons-${itemKey}`}
                  className="flex flex-col gap-0.5 pl-10"
                >
                  {item.addons.map((addon, addonIndex) => (
                    <li
                      key={`${itemKey}-addon-${addonIndex}`}
                      className="text-xs font-medium text-[var(--color-text-secondary)]"
                    >
                      + {addon}
                    </li>
                  ))}
                </ul>
              )}

              {item.notes && (
                <p className="pl-10 text-xs font-medium text-[var(--color-warning-text)]">
                  Note: {item.notes}
                </p>
              )}
            </li>
          );
        })}
      </ul>

      {/* Order-level Kitchen Notes */}
      {ticket.notes && (
        <p className="px-3 py-2 text-xs font-medium bg-[var(--color-warning-bg)] text-[var(--color-warning-text)] rounded-[var(--radius-md)]">
          Order Note: {ticket.notes}
        </p>
      )}

      {/* Ticket Status Action Button (48px+ touch target) */}
      {nextStatus && actionLabel && (
        <footer className="pt-1">
          <button
            type="button"
            disabled={isUpdating || !onTransition}
            onClick={() => onTransition?.(ticket.id, nextStatus)}
            className="w-full min-h-[48px] px-4 py-2.5 text-sm font-bold bg-[var(--color-primary)] hover:bg-[var(--color-primary-dark)] disabled:bg-[var(--color-disabled)] disabled:text-[var(--color-disabled-text)] text-[var(--color-on-primary)] rounded-[var(--radius-btn)] shadow-[var(--shadow-sm)] transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            {isUpdating ? "Updating..." : actionLabel}
          </button>
        </footer>
      )}
    </article>
  );
}
