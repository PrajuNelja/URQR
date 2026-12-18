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
  updatingItemKeys?: string[];
  canServe?: boolean;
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
    label: "Mark Ready",
    kind: "served",
    buttonClass:
      "bg-[var(--color-warning)] hover:bg-[var(--color-primary-dark)] text-[var(--color-on-primary)] border border-[var(--color-warning-text)]",
  },
  READY: {
    label: "Serve",
    kind: "completed",
    buttonClass:
      "bg-[var(--color-success)] hover:opacity-90 text-[var(--color-on-primary)] border border-[var(--color-success)]",
  },
};

function ActionIcon({ kind }: { kind: "preparing" | "served" | "completed" }) {
  if (kind === "preparing") {
    return <SkilletIcon className="w-[15px] h-[15px]" />;
  }
  if (kind === "served") {
    return <CheckCircleIcon className="w-[15px] h-[15px]" />;
  }
  return <CompletedCheckIcon className="w-[15px] h-[15px]" />;
}

/**
 * KDS Ticket Card styled with `theme.css` semantic tokens & 48px touch-spec buttons:
 * - Explicit px spacing/padding (`p-[16px]`, `gap-[12px]`) bypassing Tailwind `--spacing-4..32` override
 * - One item = one accessible `min-h-[48px]` action button (`Preparing`, `Mark Ready`, `Serve`)
 * - Enlarged `13px` timer badge with overdue red alerting suppressed once `READY` or `SERVED`
 */
export function KitchenTicketCard({
  ticket,
  nowMs,
  onTransition,
  onAdvanceItem,
  onDiscardCancelled,
  isUpdating = false,
  updatingItemKeys = [],
  canServe = true,
}: KitchenTicketCardProps) {
  const timer = evaluateKitchenTimer(ticket.createdAt, nowMs);
  const nextStatus = NEXT_KITCHEN_STATUS[ticket.kitchenStatus];
  const actionMeta =
    ticket.kitchenStatus === "READY" && !canServe
      ? undefined
      : ACTION_CONFIG[ticket.kitchenStatus];
  const isCancelledMidPrep = Boolean(ticket.cancelledMidPrep);
  const isReadyCard = ticket.kitchenStatus === "READY" && !isCancelledMidPrep;
  const isReadyOrServed =
    (ticket.kitchenStatus === "READY" || ticket.kitchenStatus === "SERVED") &&
    !isCancelledMidPrep;
  const effectiveTimerSeverity: KitchenTimerSeverity = isCancelledMidPrep
    ? "red"
    : isReadyOrServed
      ? "green"
      : timer.severity;
  const effectiveTimerLabel = isCancelledMidPrep
    ? "Cancelled"
    : isReadyOrServed
      ? "Completed"
      : timer.statusLabel;

  const cardBorderClass = isCancelledMidPrep
    ? "border-2 border-[var(--color-error)]"
    : isReadyCard
      ? "border border-[var(--color-success)]"
      : "border border-[var(--color-border)]";

  const isParcel =
    ticket.orderType?.trim().toUpperCase() === "TAKEAWAY" ||
    (!ticket.chairCode?.trim() &&
      !ticket.tableLabel?.trim() &&
      !ticket.tableCode?.trim() &&
      !ticket.tableNumber?.trim());
  const servicePoint = isParcel
    ? "PARCEL"
    : ticket.chairCode?.trim()
      ? `CHAIR ${ticket.chairCode.trim()}`
      : ticket.tableLabel?.trim() ||
        (ticket.tableCode?.trim() ? `TABLE ${ticket.tableCode.trim()}` : ticket.tableNumber);
  const headerLabel = servicePoint
    ? `${servicePoint} · #${ticket.orderNumber}`
    : `#${ticket.orderNumber}`;

  const renderItemButton = (itemKey: string, itemName: string) => {
    if (isCancelledMidPrep) {
      return (
        <button
          type="button"
          onClick={() => onDiscardCancelled?.(ticket.id)}
          className="min-h-[48px] px-[14px] py-[8px] rounded-[var(--radius-btn,8px)] bg-[var(--color-error)] text-[var(--color-on-primary)] border border-[var(--color-error)] hover:opacity-90 inline-flex items-center justify-center gap-[6px] text-[13px] font-bold shadow-[var(--shadow-sm)] active:scale-[0.98] shrink-0 transition-all cursor-pointer"
        >
          <CheckIcon className="w-[15px] h-[15px]" />
          <span>Acknowledge &amp; Discard</span>
        </button>
      );
    }

    if (!nextStatus || !actionMeta) return null;

    const canClick = Boolean(onAdvanceItem || onTransition);
    const isItemUpdating =
      isUpdating || updatingItemKeys.includes(`${ticket.id}::${itemKey}`);

    return (
      <button
        type="button"
        disabled={isItemUpdating || !canClick}
        aria-label={`${actionMeta.label} — ${itemName}`}
        onClick={() => {
          if (onAdvanceItem) {
            void onAdvanceItem(ticket.id, itemKey);
            return;
          }
          onTransition?.(ticket.id, nextStatus);
        }}
        className={`min-h-[48px] px-[14px] py-[8px] rounded-[var(--radius-btn,8px)] inline-flex items-center justify-center gap-[6px] text-[13px] leading-tight font-bold shadow-[var(--shadow-sm)] active:scale-[0.98] shrink-0 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-dark)] focus-visible:ring-offset-1 disabled:bg-[var(--color-disabled)] disabled:text-[var(--color-disabled-text)] disabled:border-transparent disabled:shadow-none disabled:cursor-not-allowed ${actionMeta.buttonClass}`}
      >
        <ActionIcon kind={actionMeta.kind} />
        <span>{isItemUpdating ? "Updating..." : actionMeta.label}</span>
      </button>
    );
  };

  return (
    <article
      data-testid={`kitchen-ticket-${ticket.id}`}
      role={isCancelledMidPrep ? "alert" : undefined}
      aria-live={isCancelledMidPrep ? "assertive" : undefined}
      className={`bg-[var(--color-surface)] ${cardBorderClass} rounded-[var(--radius-xl,12px)] p-[16px] flex flex-col gap-[12px] text-[var(--color-text)] shadow-[var(--shadow-sm)]`}
    >
      {/* Card Header: Table / Order # + Cancelled Mid-Prep (if applicable) + Elapsed Timer */}
      <header className="flex items-center justify-between gap-[8px] pb-[10px] border-b border-[var(--color-border)]">
        <div className="flex flex-wrap items-center gap-[8px] min-w-0">
          <span className="font-mono text-[13px] font-semibold text-[var(--color-text)] tabular-nums truncate">
            {headerLabel}
          </span>
          {isCancelledMidPrep && (
            <span className="inline-flex items-center gap-[4px] px-[8px] py-[2px] rounded-full bg-[var(--color-error)] text-[var(--color-on-primary)] text-[11px] font-bold uppercase tracking-wide">
              <AlertTriangleIcon className="w-[12px] h-[12px]" />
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
          data-severity={effectiveTimerSeverity}
          aria-label={`Elapsed time ${timer.formatted}, ${effectiveTimerLabel}`}
          className={`inline-flex items-center gap-[5px] px-[10px] py-[4px] rounded-full border font-mono text-[13px] font-semibold tabular-nums shrink-0 ${TIMER_BADGE_CLASSES[effectiveTimerSeverity]}`}
        >
          <ClockIcon className="w-[15px] h-[15px]" />
          <span>{timer.formatted}</span>
        </span>
      </header>

      {/* One Item = One Compact Button Line Items List */}
      <ul className="list-none m-0 p-0 flex flex-col divide-y divide-[var(--color-border-subtle)]">
        {ticket.items.map((item, idx) => {
          const itemKey =
            item.uiKey ?? item.id ?? `${ticket.id}-${item.name}-${idx}`;

          return (
            <li
              key={itemKey}
              data-testid={`kitchen-item-${itemKey}`}
              className="list-none py-[10px] first:pt-0 last:pb-0 flex items-center justify-between gap-[10px]"
            >
              <div className="flex flex-col gap-[2px] min-w-0 flex-1">
                <div className="flex items-center gap-[8px] flex-wrap">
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
                    className={`inline-flex items-center px-[8px] py-[2px] rounded-full font-mono text-[11px] font-medium tabular-nums shrink-0 ${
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
                    className="list-none m-0 p-0 flex flex-col gap-[2px] mt-[2px]"
                  >
                    {item.addons.map((addon, addonIndex) => (
                      <li
                        key={`${itemKey}-addon-${addonIndex}`}
                        className="list-none text-[12px] leading-[16px] text-[var(--color-text-secondary)]"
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
        <p className="px-[12px] py-[8px] text-[12px] font-medium bg-[var(--color-warning-bg)] text-[var(--color-warning-text)] rounded-[var(--radius-lg,8px)]">
          Order Note: {ticket.notes}
        </p>
      )}
    </article>
  );
}
