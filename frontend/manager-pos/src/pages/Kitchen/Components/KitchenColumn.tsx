import type { KitchenDisplayTicket, KitchenStatus } from "../Hooks/kitchenTypes";
import { KitchenTicketCard } from "./KitchenTicketCard";

export interface KitchenColumnProps {
  status: Exclude<KitchenStatus, "SERVED">;
  title: string;
  tickets: KitchenDisplayTicket[];
  nowMs: number;
  emptyMessage: string;
  onTransition?: (ticketId: string, nextStatus: KitchenStatus) => void;
  updatingTicketIds?: string[];
}

const COLUMN_ACCENTS: Record<Exclude<KitchenStatus, "SERVED">, string> = {
  QUEUED: "bg-[var(--color-surface-alt)] text-[var(--color-text)]",
  PREPARING: "bg-[var(--color-warning-bg)] text-[var(--color-warning-text)]",
  READY: "bg-[var(--color-success-bg)] text-[var(--color-success)]",
};

/**
 * Responsive KDS lane container for New orders, Preparing, and Ready to Pickup tickets.
 */
export function KitchenColumn({
  status,
  title,
  tickets,
  nowMs,
  emptyMessage,
  onTransition,
  updatingTicketIds = [],
}: KitchenColumnProps) {
  return (
    <section
      aria-label={`${title} column`}
      data-testid={`kitchen-column-${status.toLowerCase()}`}
      className="flex flex-col min-h-[320px] border bg-[var(--color-surface-alt)] border-[var(--color-border)] rounded-[var(--radius-2xl)] overflow-hidden"
    >
      <header className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[var(--color-border)] bg-[var(--color-surface)]">
        <h2 className="text-base font-bold text-[var(--color-text)]">
          {title}
        </h2>
        <span
          data-testid={`kitchen-count-${status.toLowerCase()}`}
          className={`inline-flex items-center justify-center min-w-[32px] h-7 px-2.5 text-sm font-mono font-bold rounded-[var(--radius-pill)] ${COLUMN_ACCENTS[status]}`}
        >
          {tickets.length}
        </span>
      </header>

      <div className="flex-1 flex flex-col gap-3 p-3 overflow-y-auto">
        {tickets.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center px-4 py-8 border border-dashed border-[var(--color-border)] bg-[var(--color-surface)] rounded-[var(--radius-xl)]">
            <p className="text-sm font-medium text-[var(--color-text-secondary)]">
              {emptyMessage}
            </p>
          </div>
        ) : (
          tickets.map((ticket) => (
            <KitchenTicketCard
              key={ticket.id}
              ticket={ticket}
              nowMs={nowMs}
              onTransition={onTransition}
              isUpdating={updatingTicketIds.includes(ticket.id)}
            />
          ))
        )}
      </div>
    </section>
  );
}
