import type { KitchenDisplayTicket, KitchenStatus } from "../Hooks/kitchenTypes";
import {
  CheckCircleIcon,
  ClockIcon,
  SkilletIcon,
  WifiSignalIcon,
} from "./KitchenIcons";
import { KitchenTicketCard } from "./KitchenTicketCard";

export interface KitchenColumnProps {
  status: Exclude<KitchenStatus, "SERVED">;
  title: string;
  tickets: KitchenDisplayTicket[];
  nowMs: number;
  emptyMessage: string;
  onTransition?: (ticketId: string, nextStatus: KitchenStatus) => void;
  onAdvanceItem?: (ticketId: string, itemKey: string) => void;
  onDiscardCancelled?: (ticketId: string) => void;
  updatingTicketIds?: string[];
}

const COLUMN_STYLES: Record<
  Exclude<KitchenStatus, "SERVED">,
  {
    topBorder: string;
    badgeBg: string;
  }
> = {
  QUEUED: {
    topBorder: "border-t-[var(--color-info-text)]",
    badgeBg: "bg-[var(--color-info-bg)] text-[var(--color-info-text)]",
  },
  PREPARING: {
    topBorder: "border-t-[var(--color-warning)]",
    badgeBg: "bg-[var(--color-warning-bg)] text-[var(--color-warning-text)]",
  },
  READY: {
    topBorder: "border-t-[var(--color-success)]",
    badgeBg: "bg-[var(--color-success-bg)] text-[var(--color-success)]",
  },
};

function StageColumnIcon({ status }: { status: Exclude<KitchenStatus, "SERVED"> }) {
  if (status === "QUEUED") return <ClockIcon className="w-4 h-4" />;
  if (status === "PREPARING") return <SkilletIcon className="w-4 h-4" />;
  return <CheckCircleIcon className="w-4 h-4" />;
}

/**
 * Responsive KDS lane styled via `theme.css` variables:
 * `--color-surface-alt` container, `--color-border`, `4px` semantic top accent border.
 */
export function KitchenColumn({
  status,
  title,
  tickets,
  nowMs,
  emptyMessage,
  onTransition,
  onAdvanceItem,
  onDiscardCancelled,
  updatingTicketIds = [],
}: KitchenColumnProps) {
  const style = COLUMN_STYLES[status];
  const itemCount = tickets.reduce((sum, t) => sum + t.items.length, 0);

  return (
    <section
      aria-label={`${title} column`}
      data-testid={`kitchen-column-${status.toLowerCase()}`}
      className={`h-full min-h-[320px] bg-[var(--color-surface-alt)] border border-[var(--color-border)] border-t-4 ${style.topBorder} rounded-[var(--radius-xl,12px)] p-4 flex flex-col gap-4 shadow-[var(--shadow-sm)]`}
    >
      <header className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--color-border)]">
        <div className="flex items-center gap-2">
          <span
            className={`w-8 h-8 rounded-full inline-flex items-center justify-center shrink-0 ${style.badgeBg}`}
          >
            <StageColumnIcon status={status} />
          </span>
          <h2
            className="text-[18px] leading-[24px] font-semibold text-[var(--color-text)]"
            style={{ fontFamily: "Newsreader, Georgia, serif" }}
          >
            {title}
          </h2>
        </div>

        <span
          data-testid={`kitchen-count-${status.toLowerCase()}`}
          className="inline-flex items-center justify-center px-2.5 py-1 rounded-full bg-[var(--color-surface)] border border-[var(--color-border)] font-mono text-[11px] font-semibold text-[var(--color-text)] tabular-nums shrink-0"
        >
          {itemCount}
        </span>
      </header>

      <div className="flex-1 flex flex-col gap-3 overflow-y-auto">
        {tickets.length === 0 ? (
          status === "QUEUED" ? (
            <div
              data-testid="kitchen-empty-queue"
              className="flex-1 flex flex-col items-center justify-center text-center gap-3 p-6 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-[var(--radius-xl,12px)]"
            >
              <span className="w-11 h-11 rounded-full bg-[var(--color-info-bg)] text-[var(--color-info-text)] inline-flex items-center justify-center">
                <ClockIcon className="w-5 h-5" />
              </span>
              <div className="flex flex-col gap-1 max-w-xs">
                <p className="text-base font-semibold text-[var(--color-text)]">
                  All caught up — the kitchen queue is empty
                </p>
                <p className="text-xs text-[var(--color-text-secondary)]">
                  New orders accepted from POS billing or room service will appear
                  here automatically.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--color-success-bg)] text-[var(--color-success)] text-[11px] font-bold">
                <WifiSignalIcon className="w-3.5 h-3.5" />
                <span>Live Sync · Waiting for incoming orders</span>
              </span>
            </div>
          ) : (
            <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-[var(--radius-xl,12px)] p-4 text-center">
              <p className="text-[12px] text-[var(--color-text-secondary)]">
                {emptyMessage}
              </p>
            </div>
          )
        ) : (
          tickets.map((ticket) => (
            <KitchenTicketCard
              key={`${status}-${ticket.id}`}
              ticket={ticket}
              nowMs={nowMs}
              onTransition={onTransition}
              onAdvanceItem={onAdvanceItem}
              onDiscardCancelled={onDiscardCancelled}
              isUpdating={updatingTicketIds.includes(ticket.id)}
            />
          ))
        )}
      </div>
    </section>
  );
}
