import { evaluateKitchenTimer } from "../Hooks/kitchenTimer";
import type { KitchenDisplayTicket } from "../Hooks/kitchenTypes";

export interface ServedDrawerProps {
  isOpen: boolean;
  tickets: KitchenDisplayTicket[];
  nowMs: number;
  onClose: () => void;
}

/**
 * Collapsible drawer shell listing completed `SERVED` kitchen tickets.
 */
export function ServedDrawer({
  isOpen,
  tickets,
  nowMs,
  onClose,
}: ServedDrawerProps) {
  if (!isOpen) return null;

  return (
    <aside
      aria-label="Served orders drawer"
      data-testid="kitchen-served-drawer"
      className="flex flex-col gap-3 p-4 border bg-[var(--color-surface)] border-[var(--color-border)] rounded-[var(--radius-2xl)] shadow-[var(--shadow-md)]"
    >
      <div className="flex items-center justify-between gap-3 pb-2 border-b border-[var(--color-border)]">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-bold text-[var(--color-text)]">
            Served Orders
          </h2>
          <span className="px-2.5 py-0.5 text-xs font-mono font-bold bg-[var(--color-surface-alt)] text-[var(--color-text-secondary)] rounded-[var(--radius-pill)]">
            {tickets.length}
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="min-h-[48px] px-4 text-sm font-semibold border border-[var(--color-border)] bg-[var(--color-surface-alt)] text-[var(--color-text)] rounded-[var(--radius-btn)] hover:border-[var(--color-primary)] transition-colors cursor-pointer"
        >
          Close
        </button>
      </div>

      {tickets.length === 0 ? (
        <p className="py-4 text-sm text-center text-[var(--color-text-secondary)]">
          No served orders yet in this shift.
        </p>
      ) : (
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {tickets.map((ticket) => {
            const timer = evaluateKitchenTimer(ticket.createdAt, nowMs);
            return (
              <li
                key={ticket.id}
                className="flex flex-col gap-1.5 p-3 border border-[var(--color-border)] bg-[var(--color-surface-alt)] rounded-[var(--radius-lg)]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-[var(--color-text)]">
                    #{ticket.orderNumber}
                  </span>
                  <span className="text-xs font-mono font-semibold text-[var(--color-success)]">
                    Done ({timer.formatted})
                  </span>
                </div>
                <p className="text-xs text-[var(--color-text-secondary)]">
                  {ticket.items
                    .map((item) => `${item.quantity}x ${item.name}`)
                    .join(", ")}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
