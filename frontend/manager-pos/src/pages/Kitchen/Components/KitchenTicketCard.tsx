import { evaluateKitchenTimer } from "../Hooks/kitchenTimer";
import {
  NEXT_KITCHEN_STATUS,
  type KitchenOrderTicket,
  type KitchenStatus,
  type KitchenTimerSeverity,
} from "../Hooks/kitchenTypes";

export interface KitchenTicketCardProps {
  ticket: KitchenOrderTicket;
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
  READY: "Mark Served",
};

/**
 * Kitchen Display ticket card scaffold using `theme.css` CSS tokens and
 * 48px+ touch targets for 1.5m–2m kitchen readability.
 */
export function KitchenTicketCard({
  ticket,
  nowMs,
  onTransition,
  isUpdating = false,
}: KitchenTicketCardProps) {
  const timer = evaluateKitchenTimer(ticket.createdAt, nowMs);
  const nextStatus = NEXT_KITCHEN_STATUS[ticket.kitchenStatus];
  const actionLabel = ACTION_LABELS[ticket.kitchenStatus];

  return (
    <article
      data-testid={`kitchen-ticket-${ticket.id}`}
      className="flex flex-col gap-3 p-4 border bg-[var(--color-surface)] border-[var(--color-border)] text-[var(--color-text)] rounded-[var(--radius-xl)] shadow-[var(--shadow-sm)]"
    >
      {/* Ticket Header: Order # + Timer Pill */}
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
          {ticket.tableLabel && (
            <p className="text-xs font-medium text-[var(--color-text-secondary)] mt-0.5">
              {ticket.tableLabel}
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

      {/* Ticket Line Items */}
      <ul className="flex flex-col gap-2">
        {ticket.items.map((item) => (
          <li
            key={item.id}
            className="flex items-start gap-2.5 text-sm leading-snug"
          >
            <span className="inline-flex items-center justify-center min-w-[28px] h-7 px-1.5 font-mono font-bold bg-[var(--color-surface-alt)] border border-[var(--color-border)] text-[var(--color-text)] rounded-[var(--radius-md)] shrink-0">
              {item.quantity}×
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <p className="font-semibold text-[var(--color-text)]">
                {item.name}
              </p>
              {item.notes && (
                <p className="text-xs font-medium text-[var(--color-warning-text)] mt-0.5">
                  Note: {item.notes}
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>

      {/* Order-level Kitchen Notes */}
      {ticket.notes && (
        <p className="px-3 py-2 text-xs font-medium bg-[var(--color-warning-bg)] text-[var(--color-warning-text)] rounded-[var(--radius-md)]">
          Order Note: {ticket.notes}
        </p>
      )}

      {/* Primary Action CTA (48px+ touch target) */}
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
