import { evaluateKitchenTimer } from "../Hooks/kitchenTimer";
import {
  NEXT_KITCHEN_STATUS,
  type KitchenDisplayTicket,
  type KitchenStatus,
  type KitchenTimerSeverity,
} from "../Hooks/kitchenTypes";
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  CheckIcon,
  ClockIcon,
  CompletedCheckIcon,
  SkilletIcon,
} from "./KitchenIcons";

export interface KitchenTicketCardProps {
  ticket: KitchenDisplayTicket;
  nowMs: number;
  onTransition?: (ticketId: string, nextStatus: KitchenStatus) => void;
  onAdvanceItem?: (ticketId: string, itemKey: string) => void;
  onDiscardCancelled?: (ticketId: string) => void;
  isUpdating?: boolean;
}

const TIMER_BADGE_CLASSES: Record<KitchenTimerSeverity, string> = {
  green:
    "bg-[var(--color-success-bg)] text-[var(--color-success)] border-[var(--color-pos-stock-in-border)]",
  amber:
    "bg-[var(--color-warning-bg)] text-[var(--color-warning-text)] border-[var(--color-warning)]/40",
  red: "bg-[var(--color-error-bg)] text-[var(--color-error)] border-[var(--color-error)]/40",
};

const ACTION_CONFIG: Partial<
  Record<
    KitchenStatus,
    {
      label: string;
      kind: "preparing" | "served" | "completed";
      buttonClass: string;
    }
  >
> = {
  QUEUED: {
    label: "Preparing",
    kind: "preparing",
    buttonClass:
      "bg-[var(--color-primary)] hover:bg-[var(--color-primary-dark)] text-[var(--color-on-primary)] border border-[var(--color-primary-dark)]",
  },
  PREPARING: {
    label: "Served",
    kind: "served",
    buttonClass:
      "bg-[var(--color-warning)] hover:bg-[var(--color-primary-dark)] text-[var(--color-on-primary)] border border-[var(--color-warning-text)]",
  },
  READY: {
    label: "Completed",
    kind: "completed",
    buttonClass:
      "bg-[var(--color-success)] hover:opacity-90 text-[var(--color-on-primary)] border border-[var(--color-success)]",
  },
};

function ActionIcon({ kind }: { kind: "preparing" | "served" | "completed" }) {
  if (kind === "preparing") return <SkilletIcon className="w-4 h-4" />;
  if (kind === "served") return <CheckCircleIcon className="w-4 h-4" />;
  return <CompletedCheckIcon className="w-4 h-4" />;
}

/**
 * KDS Ticket Card styled with `theme.css` semantic tokens:
 * - Surface & border from `--color-surface` / `--color-border`
 * - One item = one tactile `min-h-[48px]` button themed by stage (`Preparing`, `Served`, `Completed`)
 * - AAA timer severity pills & red mid-prep cancellation lock
 */
export function KitchenTicketCard({
  ticket,
  nowMs,
  onTransition,
  onAdvanceItem,
  onDiscardCancelled,
  isUpdating = false,
}: KitchenTicketCardProps) {
  const timer = evaluateKitchenTimer(ticket.createdAt, nowMs);
  const nextStatus = NEXT_KITCHEN_STATUS[ticket.kitchenStatus];
  const actionMeta = ACTION_CONFIG[ticket.kitchenStatus];
  const isCancelledMidPrep = Boolean(ticket.cancelledMidPrep);
  const isReadyCard = ticket.kitchenStatus === "READY" && !isCancelledMidPrep;

  const cardBorderClass = isCancelledMidPrep
    ? "border-2 border-[var(--color-error)]"
    : isReadyCard
      ? "border border-[var(--color-success)]"
      : "border border-[var(--color-border)]";

  const headerLabel = ticket.tableNumber
    ? `${ticket.tableNumber} · #${ticket.orderNumber}`
    : `#${ticket.orderNumber}`;

  const renderItemButton = (itemKey: string, itemName: string) => {
    if (isCancelledMidPrep) {
      return (
        <button
          type="button"
          onClick={() => onDiscardCancelled?.(ticket.id)}
          className="min-h-[48px] px-4 py-2 rounded-[var(--radius-btn,8px)] bg-[var(--color-error)] text-[var(--color-on-primary)] border border-[var(--color-error)] hover:opacity-90 inline-flex items-center justify-center gap-1.5 text-xs font-bold shadow-[var(--shadow-sm)] active:scale-[0.98] shrink-0 transition-all cursor-pointer"
        >
          <CheckIcon className="w-4 h-4" />
          <span>Acknowledge &amp; Discard</span>
        </button>
      );
    }

    if (!nextStatus || !actionMeta) return null;

    const canClick = Boolean(onAdvanceItem || onTransition);

    return (
      <button
        type="button"
        disabled={isUpdating || !canClick}
        aria-label={`${actionMeta.label} — ${itemName}`}
        onClick={() => {
          if (onAdvanceItem) {
            void onAdvanceItem(ticket.id, itemKey);
            return;
          }
          onTransition?.(ticket.id, nextStatus);
        }}
        className={`min-h-[48px] min-w-[120px] px-4 py-2 rounded-[var(--radius-btn,8px)] inline-flex items-center justify-center gap-1.5 text-xs font-bold shadow-[var(--shadow-sm)] active:scale-[0.98] shrink-0 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-dark)] focus-visible:ring-offset-1 disabled:bg-[var(--color-disabled)] disabled:text-[var(--color-disabled-text)] disabled:border-transparent disabled:shadow-none disabled:cursor-not-allowed ${actionMeta.buttonClass}`}
      >
        <ActionIcon kind={actionMeta.kind} />
        <span>{isUpdating ? "Updating..." : actionMeta.label}</span>
      </button>
    );
  };

  return (
    <article
      data-testid={`kitchen-ticket-${ticket.id}`}
      role={isCancelledMidPrep ? "alert" : undefined}
      aria-live={isCancelledMidPrep ? "assertive" : undefined}
      className={`bg-[var(--color-surface)] ${cardBorderClass} rounded-[var(--radius-xl,12px)] p-4 flex flex-col gap-3 text-[var(--color-text)] shadow-[var(--shadow-sm)]`}
    >
      {/* Card Header: Table / Order # + Cancelled Mid-Prep (if applicable) + Elapsed Timer */}
      <header className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--color-border)]">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="font-mono text-[13px] font-semibold text-[var(--color-text)] tabular-nums truncate">
            {headerLabel}
          </span>
          {isCancelledMidPrep && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--color-error)] text-[var(--color-on-primary)] text-[11px] font-bold uppercase tracking-wide">
              <AlertTriangleIcon className="w-3 h-3" />
              <span>
                {ticket.cancelledMidPrep === "after_prep"
                  ? "Cancelled After Prep"
                  : "Cancelled Mid-Prep"}
              </span>
            </span>
          )}
        </div>

        <span
          data-testid={`kitchen-timer-${ticket.id}`}
          data-severity={isCancelledMidPrep ? "red" : timer.severity}
          aria-label={`Elapsed time ${timer.formatted}, ${timer.statusLabel}`}
          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border font-mono text-[11px] font-medium tabular-nums shrink-0 ${
            isCancelledMidPrep
              ? TIMER_BADGE_CLASSES.red
              : TIMER_BADGE_CLASSES[timer.severity]
          }`}
        >
          <ClockIcon className="w-3.5 h-3.5" />
          <span>{timer.formatted}</span>
        </span>
      </header>

      {/* One Item = One Button Line Items List */}
      <ul className="flex flex-col divide-y divide-[var(--color-border-subtle)]">
        {ticket.items.map((item, idx) => {
          const itemKey =
            item.uiKey ?? item.id ?? `${ticket.id}-${item.name}-${idx}`;

          return (
            <li
              key={itemKey}
              data-testid={`kitchen-item-${itemKey}`}
              className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
            >
              <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3
                    className={`text-[14px] font-bold leading-[20px] text-balance ${
                      isCancelledMidPrep
                        ? "text-[var(--color-text-secondary)] line-through"
                        : "text-[var(--color-text)]"
                    }`}
                  >
                    {item.name}
                  </h3>
                  <span
                    data-testid={`kitchen-item-qty-${itemKey}`}
                    className={`inline-flex items-center px-2 py-0.5 rounded-full font-mono text-[11px] font-medium tabular-nums shrink-0 ${
                      isCancelledMidPrep
                        ? "bg-[var(--color-error-bg)] text-[var(--color-error)]"
                        : "bg-[var(--color-surface-alt)] text-[var(--color-primary-dark)] border border-[var(--color-border)]"
                    }`}
                  >
                    {item.quantity}x
                  </span>
                </div>

                {/* Add-ons placed below each item */}
                {item.addons && item.addons.length > 0 && (
                  <ul
                    data-testid={`kitchen-item-addons-${itemKey}`}
                    className="flex flex-col gap-0.5 mt-0.5"
                  >
                    {item.addons.map((addon, addonIndex) => (
                      <li
                        key={`${itemKey}-addon-${addonIndex}`}
                        className="text-[12px] leading-[16px] text-[var(--color-text-secondary)]"
                      >
                        + {addon}
                      </li>
                    ))}
                  </ul>
                )}

                {item.notes && (
                  <p className="text-[12px] leading-[16px] text-[var(--color-text-secondary)] text-balance">
                    Note: {item.notes}
                  </p>
                )}

                {isCancelledMidPrep && (
                  <p className="text-[12px] leading-[16px] font-bold text-[var(--color-error)]">
                    {ticket.cancelReason ??
                      "Stop cooking immediately · Voided at POS"}
                  </p>
                )}
              </div>

              {renderItemButton(itemKey, item.name)}
            </li>
          );
        })}
      </ul>

      {ticket.notes && !isCancelledMidPrep && (
        <p className="px-3 py-2 text-[12px] font-medium bg-[var(--color-warning-bg)] text-[var(--color-warning-text)] rounded-[var(--radius-lg,8px)]">
          Order Note: {ticket.notes}
        </p>
      )}
    </article>
  );
}
