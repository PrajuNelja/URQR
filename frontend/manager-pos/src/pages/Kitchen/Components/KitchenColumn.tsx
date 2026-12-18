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
}

const COLUMN_STYLES: Record<
  Exclude<KitchenStatus, "SERVED">,
  {
    topBorder: string;
    iconColor: string;
    emptyBadgeBg: string;
    emptySubtitle: string;
  }
> = {
  QUEUED: {
    topBorder: "border-t-[var(--color-info-text)]",
    iconColor: "text-[var(--color-info-text)]",
    emptyBadgeBg: "bg-[var(--color-info-bg)] text-[var(--color-info-text)]",
    emptySubtitle:
      "New orders accepted from POS billing or room service will appear here automatically.",
  },
  PREPARING: {
    topBorder: "border-t-[var(--color-warning)]",
    iconColor: "text-[var(--color-warning-text)]",
    emptyBadgeBg:
      "bg-[var(--color-warning-bg)] text-[var(--color-warning-text)]",
    emptySubtitle:
      "Items moved from Queued will appear here while active on the kitchen line.",
  },
  READY: {
    topBorder: "border-t-[var(--color-success)]",
    iconColor: "text-[var(--color-success)]",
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
 * Responsive KDS lane styled via `theme.css` variables using explicit px dimensions
 * (preventing `--spacing-4..32` collision) and centered empty cards in every column.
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
}: KitchenColumnProps) {
  const style = COLUMN_STYLES[status];
  const itemCount = tickets.reduce((sum, t) => sum + t.items.length, 0);

  return (
    <section
      aria-label={`${title} column`}
      data-testid={`kitchen-column-${status.toLowerCase()}`}
      className={`h-full min-h-[360px] lg:min-h-0 bg-[var(--color-surface-alt)] border border-[var(--color-border)] border-t-4 ${style.topBorder} rounded-[var(--radius-xl,12px)] p-[16px] flex flex-col gap-[16px] shadow-[var(--shadow-sm)]`}
    >
      <header className="flex items-center justify-between gap-[8px] pb-[10px] border-b border-[var(--color-border)] shrink-0">
        <div className="flex items-center gap-[8px] min-w-0">
          <span className={`inline-flex items-center justify-center shrink-0 ${style.iconColor}`}>
            <StageColumnIcon status={status} className="w-[18px] h-[18px]" />
          </span>
          <h2
            className="text-[18px] leading-[24px] font-semibold text-[var(--color-text)] truncate"
            style={{ fontFamily: "Newsreader, Georgia, serif" }}
          >
            {title}
          </h2>
        </div>

        <span
          data-testid={`kitchen-count-${status.toLowerCase()}`}
          className="inline-flex items-center justify-center px-[10px] py-[2px] rounded-full bg-[var(--color-surface)] border border-[var(--color-border)] font-mono text-[11px] font-semibold text-[var(--color-text)] tabular-nums shrink-0"
        >
          {itemCount}
        </span>
      </header>

      <div className="flex-1 min-h-0 flex flex-col gap-[12px] overflow-y-auto">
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
            />
          ))
        )}
      </div>
    </section>
  );
}
