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
  updatingItemKeys?: string[];
  canServe?: boolean;
  isOffline?: boolean;
}

const COLUMN_STYLES: Record<
  Exclude<KitchenStatus, "SERVED">,
  {
    laneClass: string;
    emptyBadgeBg: string;
    emptySubtitle: string;
  }
> = {
  QUEUED: {
    laneClass: "lane-blue",
    emptyBadgeBg: "bg-[var(--color-info-bg)] text-[var(--color-info-text)]",
    emptySubtitle:
      "New orders accepted from POS billing or room service will appear here automatically.",
  },
  PREPARING: {
    laneClass: "lane-orange",
    emptyBadgeBg:
      "bg-[var(--color-warning-bg)] text-[var(--color-warning-text)]",
    emptySubtitle:
      "Items moved from Queued will appear here while active on the kitchen line.",
  },
  READY: {
    laneClass: "lane-green",
    emptyBadgeBg: "bg-[var(--color-success-bg)] text-[var(--color-success)]",
    emptySubtitle:
      "Items marked Served from Preparing will appear here ready for table pickup.",
  },
};

function StageColumnIcon({
  status,
  className = "w-[18px] h-[18px]",
}: {
  status: Exclude<KitchenStatus, "SERVED">;
  className?: string;
}) {
  if (status === "QUEUED") return <ClockIcon className={className} />;
  if (status === "PREPARING") return <SkilletIcon className={className} />;
  return <CheckCircleIcon className={className} />;
}

/**
 * Responsive KDS lane matching the standalone KDS display while preserving
 * contract test IDs, headings, and centered empty states.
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
  updatingItemKeys = [],
  canServe = true,
  isOffline = false,
}: KitchenColumnProps) {
  const style = COLUMN_STYLES[status];
  const itemCount = tickets.reduce((sum, t) => sum + t.items.length, 0);

  return (
    <section
      aria-label={`${title} column`}
      data-testid={`kitchen-column-${status.toLowerCase()}`}
      className={`lane ${style.laneClass}`}
    >
      <header className="lane-header">
        <div className="lane-title">
          <span className="lane-indicator" />
          <h2>{title}</h2>
        </div>

        <span
          data-testid={`kitchen-count-${status.toLowerCase()}`}
          className="lane-count tabular-nums"
        >
          {itemCount}
        </span>
      </header>

      <div className="lane-content">
        {tickets.length === 0 ? (
          <div
            data-testid={
              status === "QUEUED"
                ? "kitchen-empty-queue"
                : `kitchen-empty-${status.toLowerCase()}`
            }
            className="flex-1 flex flex-col items-center justify-center text-center gap-[12px] p-[24px] bg-[var(--color-surface)] border border-[var(--color-border)] rounded-[var(--radius-xl,12px)]"
          >
            <span
              className={`w-[44px] h-[44px] rounded-full inline-flex items-center justify-center ${style.emptyBadgeBg}`}
            >
              <StageColumnIcon status={status} className="w-[20px] h-[20px]" />
            </span>
            <div className="flex flex-col gap-[4px] max-w-[260px]">
              <p className="text-[15px] leading-[20px] font-semibold text-[var(--color-text)]">
                {status === "QUEUED"
                  ? "All caught up — the kitchen queue is empty"
                  : emptyMessage}
              </p>
              <p className="text-[12px] leading-[16px] text-[var(--color-text-secondary)]">
                {style.emptySubtitle}
              </p>
            </div>
            {status === "QUEUED" && (
              <span className="inline-flex items-center gap-[6px] px-[12px] py-[4px] rounded-full bg-[var(--color-success-bg)] text-[var(--color-success)] text-[11px] font-bold">
                <WifiSignalIcon className="w-[14px] h-[14px]" />
                <span>Live Sync · Waiting for incoming orders</span>
              </span>
            )}
          </div>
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
              updatingItemKeys={updatingItemKeys}
              canServe={canServe}
              isOffline={isOffline}
            />
          ))
        )}
      </div>
    </section>
  );
}
