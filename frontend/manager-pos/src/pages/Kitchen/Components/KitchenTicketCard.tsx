import { evaluateKitchenTimer } from "../Hooks/kitchenTimer";
import { MenuItemImage } from "../../../components/MenuItemImage";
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
  isOffline?: boolean;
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

function formatOrderActorName(value?: string | null): string | undefined {
  const clean = value?.trim();
  if (!clean) return undefined;
  const name = clean.includes("@") ? clean.split("@")[0] ?? clean : clean;
  const words = name
    .split(/[._-]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (words.length === 0) return undefined;
  return words
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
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
  isOffline = false,
}: KitchenTicketCardProps) {
  const timer = evaluateKitchenTimer(ticket.createdAt, nowMs);
  const nextStatus = NEXT_KITCHEN_STATUS[ticket.kitchenStatus];
  const actionMeta =
    ticket.kitchenStatus === "READY" && !canServe
      ? undefined
      : ACTION_CONFIG[ticket.kitchenStatus];
  const isCancelledMidPrep = Boolean(ticket.cancelledMidPrep);
  const isReadyOrServed =
    (ticket.kitchenStatus === "READY" || ticket.kitchenStatus === "SERVED") &&
    !isCancelledMidPrep;
  const serverOverdue = !isCancelledMidPrep && !isReadyOrServed && Boolean(ticket.overdue);
  const effectiveTimerSeverity: KitchenTimerSeverity = isCancelledMidPrep
    ? "red"
    : isReadyOrServed
      ? "green"
      : serverOverdue
        ? "red"
        : timer.severity;
  const effectiveTimerLabel = isCancelledMidPrep
    ? "Cancelled"
    : isReadyOrServed
      ? "Completed"
      : serverOverdue
        ? `Overdue${ticket.overdueMinutes ? ` +${ticket.overdueMinutes}m` : ""} · ${timer.statusLabel}`
        : timer.statusLabel;
  const parcelReadyRemainingMs = ticket.parcelReadySince === undefined
    ? null
    : Math.max(0, 180000 - Math.max(0, nowMs - ticket.parcelReadySince));
  const parcelReadyRemainingSeconds = parcelReadyRemainingMs === null
    ? null
    : Math.ceil(parcelReadyRemainingMs / 1000);
  const displayTimer = parcelReadyRemainingSeconds === null
    ? timer.formatted
    : `${Math.floor(parcelReadyRemainingSeconds / 60)}:${String(parcelReadyRemainingSeconds % 60).padStart(2, "0")}`;
  const displayTimerSeverity: KitchenTimerSeverity = parcelReadyRemainingMs === null
    ? effectiveTimerSeverity
    : parcelReadyRemainingMs <= 30_000
      ? "red"
      : parcelReadyRemainingMs <= 60_000
        ? "amber"
        : "green";
  const displayTimerLabel = parcelReadyRemainingMs === null
    ? effectiveTimerLabel
    : `Parcel pickup time remaining ${displayTimer}`;

  const cardBorderClass = isCancelledMidPrep
    ? "border-2 border-[var(--color-error)]"
    : isReadyOrServed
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
        (ticket.tableCode?.trim() ? `TABLE ${ticket.tableCode.trim()}` : ticket.tableNumber) ||
        "COUNTER";
  const orderSource = ticket.orderSource?.trim().toUpperCase();
  const orderSourceLabel =
    orderSource === "WAITER"
      ? formatOrderActorName(ticket.waiterName) ?? "Waiter"
      : orderSource === "QR_CUSTOMER"
        ? ticket.customerName?.trim() || "Customer"
        : "POS";

  const renderItemButton = (itemKeys: string[], itemName: string) => {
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

    if (
      itemKeys.length > 0 &&
      itemKeys.every((k) => ticket.parcelPickupHoldItemIds?.includes(k))
    ) {
      return <span className="item-status item-status-ready">READY</span>;
    }

    const canClick = Boolean(onAdvanceItem || onTransition);
    const isItemUpdating =
      isUpdating ||
      itemKeys.some((k) => updatingItemKeys.includes(`${ticket.id}::${k}`));

    return (
      <button
        type="button"
        disabled={!canClick || isOffline}
        aria-busy={isItemUpdating || undefined}
        aria-label={`${actionMeta.label} — ${itemName}`}
        onClick={async () => {
          if (isItemUpdating) return;
          if (onAdvanceItem) {
            for (const k of itemKeys) {
              await onAdvanceItem(ticket.id, k);
            }
            return;
          }
          onTransition?.(ticket.id, nextStatus);
        }}
        className={`item-action min-h-[48px] px-[14px] py-[8px] rounded-[var(--radius-btn,8px)] inline-flex items-center justify-center gap-[6px] text-[13px] leading-tight font-bold shadow-[var(--shadow-sm)] active:scale-[0.98] shrink-0 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary-dark)] focus-visible:ring-offset-1 disabled:bg-[var(--color-disabled)] disabled:text-[var(--color-disabled-text)] disabled:border-transparent disabled:shadow-none disabled:cursor-not-allowed ${actionMeta.buttonClass}`}
      >
        <ActionIcon kind={actionMeta.kind} />
        <span>{actionMeta.label}</span>
      </button>
    );
  };

  const severityCardClass =
    effectiveTimerSeverity === "red"
      ? "ticket-urgent"
      : effectiveTimerSeverity === "amber"
        ? "ticket-late"
        : isReadyOrServed
          ? "ticket-ready"
          : "";

  return (
    <article
      data-testid={`kitchen-ticket-${ticket.id}`}
      role={isCancelledMidPrep ? "alert" : undefined}
      aria-live={isCancelledMidPrep ? "assertive" : undefined}
      className={`ticket-card ticket-${ticket.kitchenStatus.toLowerCase()} ${severityCardClass} ${cardBorderClass}`}
    >
      {/* Card Header: Service Point, Status Pill, Order #, & Elapsed Timer */}
      <header className="ticket-header">
        <div className="ticket-heading-main">
          <div className="ticket-title-row">
            <h3>{servicePoint}</h3>
            <span className="ticket-state">
              {ticket.kitchenStatus.replace("_", " ")}
            </span>
            {isCancelledMidPrep && (
              <span className="inline-flex items-center gap-[4px] px-[8px] py-[2px] rounded-full bg-[var(--color-error)] text-[var(--color-on-primary)] text-[10px] font-bold uppercase tracking-wide shrink-0">
                <AlertTriangleIcon className="w-[11px] h-[11px]" />
                <span>
                  {ticket.cancelledMidPrep === "after_prep"
                    ? "Cancelled After Prep"
                    : "Cancelled Mid-Prep"}
                </span>
              </span>
            )}
          </div>
          <p className="ticket-meta">
            <strong>#{ticket.orderNumber}</strong>
            <span aria-hidden="true">·</span>
            <span>{orderSourceLabel}</span>
          </p>
        </div>

        <span
          data-testid={`kitchen-timer-${ticket.id}`}
          data-severity={displayTimerSeverity}
          aria-label={displayTimerLabel}
          title={parcelReadyRemainingMs === null ? undefined : "Parcel pickup time remaining"}
          className={`ticket-age ${
            displayTimerSeverity === "red"
              ? "urgent"
              : displayTimerSeverity === "amber"
                ? "late"
                : ""
          } border text-[13px] ${TIMER_BADGE_CLASSES[displayTimerSeverity]}`}
        >
          <ClockIcon className="w-[14px] h-[14px]" />
          <span>
            {serverOverdue && parcelReadyRemainingMs === null
              ? `LATE${ticket.overdueMinutes ? ` +${ticket.overdueMinutes}m` : ""} · ${displayTimer}`
              : !isCancelledMidPrep && !isReadyOrServed && ticket.etaMinMinutes != null && ticket.etaMaxMinutes != null && parcelReadyRemainingMs === null
                ? `~${ticket.etaMinMinutes}–${ticket.etaMaxMinutes}m · ${displayTimer}`
                : displayTimer}
          </span>
        </span>
      </header>

      {/* One Item = One Compact Button Line Items List */}
      <ul className="ticket-items">
        {(() => {
          const grouped: Array<{
            itemKey: string;
            itemKeys: string[];
            name: string;
            quantity: number;
            notes?: string | null;
            imageUrl?: string | null;
            addonCounts: Map<string, number>;
            stationLabel?: string | null;
            etaMinMinutes?: number | null;
            etaMaxMinutes?: number | null;
            overdue?: boolean | null;
            overdueMinutes?: number | null;
          }> = [];
          const byGroup = new Map<string, number>();
          ticket.items.forEach((item, idx) => {
            const itemKey =
              item.uiKey ?? item.id ?? `${ticket.id}-${item.name}-${idx}`;
            const groupKey = `${item.name.trim().toLowerCase()}::${(item.notes ?? "").trim()}::${item.kitchenStatus ?? ticket.kitchenStatus}`;
            const existingIdx = byGroup.get(groupKey);
            if (existingIdx === undefined) {
              const addonCounts = new Map<string, number>();
              for (const addon of item.addons ?? []) {
                const label = addon.trim();
                if (label) addonCounts.set(label, (addonCounts.get(label) ?? 0) + item.quantity);
              }
              byGroup.set(groupKey, grouped.length);
              grouped.push({
                itemKey,
                itemKeys: [itemKey],
                name: item.name,
                quantity: item.quantity,
                notes: item.notes,
                imageUrl: item.imageUrl,
                addonCounts,
                stationLabel: item.stationLabel ?? null,
                etaMinMinutes: item.etaMinMinutes ?? null,
                etaMaxMinutes: item.etaMaxMinutes ?? null,
                overdue: item.overdue ?? null,
                overdueMinutes: item.overdueMinutes ?? null,
              });
            } else {
              const target = grouped[existingIdx];
              target.quantity += item.quantity;
              target.itemKeys.push(itemKey);
              if (!target.stationLabel && item.stationLabel) {
                target.stationLabel = item.stationLabel;
              }
              if (item.overdue) {
                target.overdue = true;
                target.overdueMinutes = Math.max(target.overdueMinutes ?? 0, item.overdueMinutes ?? 0) || null;
              }
              if (item.etaMaxMinutes != null && (target.etaMaxMinutes == null || item.etaMaxMinutes > target.etaMaxMinutes)) {
                target.etaMinMinutes = item.etaMinMinutes ?? target.etaMinMinutes;
                target.etaMaxMinutes = item.etaMaxMinutes;
              }
              for (const addon of item.addons ?? []) {
                const label = addon.trim();
                if (label) target.addonCounts.set(label, (target.addonCounts.get(label) ?? 0) + item.quantity);
              }
            }
          });

          return grouped.map((group) => {
            const formattedAddons = Array.from(group.addonCounts.entries()).map(
              ([label, count]) =>
                count > 1 ? `${count}× ${label}` : label,
            );
            return (
              <li
                key={group.itemKey}
                data-testid={`kitchen-item-${group.itemKey}`}
                className="ticket-item"
              >
                <div className="item-main">
                  <MenuItemImage
                    name={group.name}
                    imageUrl={group.imageUrl}
                    className="kitchen-ticket-item-image"
                  />
                  <span
                    data-testid={`kitchen-item-qty-${group.itemKey}`}
                    className={`item-quantity tabular-nums ${
                      isCancelledMidPrep
                        ? "!bg-[var(--color-error-bg)] !text-[var(--color-error)]"
                        : ""
                    }`}
                  >
                    {group.quantity}x
                  </span>
                  <div className="flex flex-col gap-[2px] min-w-0 flex-1">
                    <h3
                      className={`item-name text-balance ${
                        isCancelledMidPrep
                          ? "text-[var(--color-text-secondary)] line-through"
                          : "text-[var(--color-text)]"
                      }`}
                    >
                      {group.name}
                    </h3>

                    {!isCancelledMidPrep && (group.stationLabel || (group.etaMinMinutes != null && group.etaMaxMinutes != null) || group.overdue) && (
                      <span
                        className={`inline-flex w-fit max-w-full flex-wrap items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
                          group.overdue && !isReadyOrServed
                            ? "border-[#F3D9A4] bg-[#FEF6E7] text-[#B56E18]"
                            : isReadyOrServed
                              ? "border-[#CBE3D1] bg-[#EEF7F0] text-[#2A7B46]"
                              : "border-[var(--color-border)] bg-[var(--color-surface-alt)] text-[var(--color-text-secondary)]"
                        }`}
                      >
                        {group.stationLabel ? <span>{group.stationLabel}</span> : null}
                        {group.overdue && !isReadyOrServed ? (
                          <span>
                            {group.stationLabel ? "· " : ""}LATE{group.overdueMinutes ? ` +${group.overdueMinutes}m` : ""}
                          </span>
                        ) : group.etaMinMinutes != null && group.etaMaxMinutes != null && !isReadyOrServed ? (
                          <span>
                            {group.stationLabel ? "· " : ""}~{group.etaMinMinutes}–{group.etaMaxMinutes}m
                          </span>
                        ) : null}
                      </span>
                    )}

                    {/* Combo children & regular Add-ons placed below each item (Scenario 3.8) */}
                    {formattedAddons.length > 0 && (() => {
                      const comboLines = formattedAddons.filter((a) =>
                        /(?:^\d+×\s*)?Combo:/i.test(a),
                      );
                      const addonLines = formattedAddons.filter(
                        (a) => !/(?:^\d+×\s*)?Combo:/i.test(a),
                      );
                      return (
                        <>
                          {comboLines.length > 0 && (
                            <div className="mt-0.5 flex flex-col gap-[2px] rounded-[6px] border border-[#E7C9A5] bg-[#FDF5E8] px-2 py-1 text-[11.5px] font-semibold text-[#7A3D17]">
                              {comboLines.map((line, comboIdx) => (
                                <span key={`${group.itemKey}-combo-${comboIdx}`}>
                                  {line.replace(/\s*\[[A-Z_]+\]/g, "")}
                                </span>
                              ))}
                            </div>
                          )}
                          {addonLines.length > 0 && (
                            <ul
                              data-testid={`kitchen-item-addons-${group.itemKey}`}
                              className="item-addons list-none m-0 p-0 flex flex-col gap-[2px]"
                            >
                              {addonLines.map((addon, addonIndex) => (
                                <li key={`${group.itemKey}-addon-${addonIndex}`} className="list-none">
                                  + {addon}
                                </li>
                              ))}
                            </ul>
                          )}
                        </>
                      );
                    })()}

                    {group.notes && (
                      <p className="item-note text-balance">
                        Note: {group.notes}
                      </p>
                    )}

                    {isCancelledMidPrep && (
                      <p className="text-[12px] leading-[16px] font-bold text-[var(--color-error)]">
                        {ticket.cancelReason ??
                          "Stop cooking immediately · Voided at POS"}
                      </p>
                    )}
                  </div>
                </div>

                {renderItemButton(group.itemKeys, group.name)}
              </li>
            );
          });
        })()}
      </ul>

      {ticket.notes && !isCancelledMidPrep && (
        <div className="ticket-note-footer">
          <p className="px-[12px] py-[8px] text-[12px] font-medium bg-[var(--color-warning-bg)] text-[var(--color-warning-text)] rounded-[var(--radius-lg,8px)] m-0">
            Order Note: {ticket.notes}
          </p>
        </div>
      )}
    </article>
  );
}
