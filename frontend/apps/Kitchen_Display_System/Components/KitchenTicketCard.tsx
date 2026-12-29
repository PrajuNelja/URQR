import {
  ArrowRight, Check, Clock3, MessageSquareText, Play, Utensils, X,
} from "lucide-react";
import {
  getServicePoint,
  KITCHEN_AMBER_AFTER_MINUTES,
  KITCHEN_URGENT_AFTER_MINUTES,
} from "../Config/kitchenConfig";
import { MenuItemImage } from "./MenuItemImage";
import type { KitchenTicket, KitchenLaneStatus, KitchenStatus } from "../Types/kitchen";

interface Props {
  ticket: KitchenTicket;
  laneStatus: KitchenLaneStatus;
  now: number;
  serverNow?: number;
  role: string;
  isUpdating: boolean;
  isOffline?: boolean;
  updatingKeys: Set<string>;
  onAdvanceItem: (ticket: KitchenTicket, itemId: string, target: KitchenStatus) => void;
  onAdvanceTicket: (ticket: KitchenTicket, from: KitchenStatus, target: KitchenStatus) => void;
  onVanishItem: (ticketId: string, itemId: string) => void;
  onVanishAll: (ticketId: string) => void;
}

function elapsed(ticket: KitchenTicket, now: number) {
  const created = new Date(ticket.createdAt).getTime();
  const elapsedSeconds = Number.isFinite(created) ? Math.max(0, Math.floor((now - created) / 1000)) : 0;
  const minutes = Math.floor(elapsedSeconds / 60);
  const seconds = elapsedSeconds % 60;
  return {
    label: `${minutes}:${String(seconds).padStart(2, "0")}`,
    level: minutes >= KITCHEN_URGENT_AFTER_MINUTES ? "urgent" : minutes >= KITCHEN_AMBER_AFTER_MINUTES ? "late" : "",
  };
}

function parcelReadyCountdown(readySince: number, now: number) {
  const elapsedSeconds = Math.max(0, now - readySince);
  const remainingSeconds = Math.max(0, Math.ceil((180000 - elapsedSeconds) / 1000));
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;
  return {
    label: `${minutes}:${String(seconds).padStart(2, "0")}`,
    level: remainingSeconds <= 30 ? "urgent" : remainingSeconds <= 60 ? "late" : "",
  };
}

function statusLabel(status: KitchenStatus | undefined) {
  return status?.replace("_", " ") ?? "QUEUED";
}

interface GroupedKitchenDisplayItem {
  key: string;
  name: string;
  imageUrl?: string | null;
  quantity: number;
  notes?: string | null;
  addons: string[];
  itemIds: string[];
  hasAnyActionableId: boolean;
  isCancelled: boolean;
  cancelReason?: string | null;
  stationLabel?: string | null;
  etaStatus?: string | null;
  etaMinMinutes?: number | null;
  etaMaxMinutes?: number | null;
  overdue?: boolean | null;
  overdueMinutes?: number | null;
}

function groupKitchenDisplayItems(items: KitchenTicket["items"]): GroupedKitchenDisplayItem[] {
  const groups: Array<{
    key: string;
    name: string;
    imageUrl?: string | null;
    quantity: number;
    notes?: string | null;
    addonCounts: Map<string, number>;
    itemIds: string[];
    isCancelled: boolean;
    cancelReason?: string | null;
    stationLabel?: string | null;
    etaStatus?: string | null;
    etaMinMinutes?: number | null;
    etaMaxMinutes?: number | null;
    overdue?: boolean | null;
    overdueMinutes?: number | null;
  }> = [];
  const byKey = new Map<string, number>();

  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx];
    const cleanName = item.name.trim();
    const cleanNotes = item.notes?.trim() ?? "";
    const cleanCancelReason = item.cancelReason?.trim() ?? "";
    const groupKey = `${cleanName.toLowerCase()}::${cleanNotes}::${item.kitchenStatus}::${cleanCancelReason}`;
    const existingIdx = byKey.get(groupKey);
    if (existingIdx === undefined) {
      const addonCounts = new Map<string, number>();
      for (const addon of item.addons ?? []) {
        const label = addon.trim();
        if (label) addonCounts.set(label, (addonCounts.get(label) ?? 0) + item.quantity);
      }
      byKey.set(groupKey, groups.length);
      groups.push({
        key: item.id ?? `${cleanName}-${idx}`,
        name: item.name,
        imageUrl: typeof item.imageUrl === "string" ? item.imageUrl : null,
        quantity: item.quantity,
        notes: item.notes,
        addonCounts,
        itemIds: item.id ? [item.id] : [],
        isCancelled: item.kitchenStatus === "CANCELLED",
        cancelReason: item.cancelReason,
        stationLabel: item.stationLabel ?? null,
        etaStatus: item.etaStatus ?? null,
        etaMinMinutes: item.etaMinMinutes ?? null,
        etaMaxMinutes: item.etaMaxMinutes ?? null,
        overdue: item.overdue ?? null,
        overdueMinutes: item.overdueMinutes ?? null,
      });
    } else {
      const target = groups[existingIdx];
      target.quantity += item.quantity;
      if (!target.imageUrl && typeof item.imageUrl === "string") {
        target.imageUrl = item.imageUrl;
      }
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
      if (item.id) target.itemIds.push(item.id);
      for (const addon of item.addons ?? []) {
        const label = addon.trim();
        if (label) target.addonCounts.set(label, (target.addonCounts.get(label) ?? 0) + item.quantity);
      }
    }
  }

  return groups.map((g) => ({
    key: g.key,
    name: g.name,
    imageUrl: g.imageUrl,
    quantity: g.quantity,
    notes: g.notes,
    addons: Array.from(g.addonCounts.entries()).map(([label, count]) =>
      g.quantity > 1 && count < g.quantity ? `${count}× ${label}` : label,
    ),
    itemIds: g.itemIds,
    hasAnyActionableId: g.itemIds.length > 0,
    isCancelled: g.isCancelled || (g.itemIds.length > 0 && items.some((item) => item.id === g.itemIds[0] && item.kitchenStatus === "CANCELLED")),
    cancelReason: g.cancelReason,
    stationLabel: g.stationLabel,
    etaStatus: g.etaStatus,
    etaMinMinutes: g.etaMinMinutes,
    etaMaxMinutes: g.etaMaxMinutes,
    overdue: g.overdue,
    overdueMinutes: g.overdueMinutes,
  }));
}

function formatOrderActorName(value?: string | null): string | undefined {
  const clean = value?.trim();
  if (!clean) return undefined;
  const name = clean.includes("@") ? clean.split("@")[0] ?? clean : clean;
  const words = name.split(/[._-]+/).map((part) => part.trim()).filter(Boolean);
  return words.length > 0
    ? words.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ")
    : undefined;
}

function orderSourceLabel(ticket: KitchenTicket) {
  switch (ticket.orderSource?.trim().toUpperCase()) {
    case "WAITER":
      return formatOrderActorName(ticket.waiterName) ?? "Waiter";
    case "QR_CUSTOMER":
      return ticket.customerName?.trim() || "Customer";
    case "POS":
    default:
      return "POS";
  }
}

export function KitchenTicketCard(props: Props) {
  const ticket = props.ticket;
  const items = ticket.items.filter((item) => {
    const status = item.kitchenStatus ?? ticket.kitchenStatus;
    if (status === props.laneStatus) return true;
    if (status !== "CANCELLED") return false;
    if (item.cancelledFromStatus) return item.cancelledFromStatus === props.laneStatus;
    return ticket.cancelledMidPrep === (props.laneStatus === "READY" ? "after_prep" : "mid_prep") && props.laneStatus !== "QUEUED";
  });
  const hasCancelledItems = items.some((item) => item.kitchenStatus === "CANCELLED");
  const isParcelReady =
    props.laneStatus === "READY" &&
    getServicePoint(ticket) === "PARCEL" &&
    ticket.parcelReadySince !== undefined;
  const serverOverdue =
    !ticket.cancelledMidPrep &&
    props.laneStatus !== "READY" &&
    Boolean(ticket.overdue);
  const age = ticket.cancelledMidPrep
    ? { label: "Cancelled", level: "urgent" }
    : isParcelReady
      ? parcelReadyCountdown(ticket.parcelReadySince!, props.now)
      : (() => {
          const base = elapsed(ticket, props.serverNow ?? props.now);
          if (serverOverdue) {
            return {
              label: `LATE${ticket.overdueMinutes ? ` +${ticket.overdueMinutes}m` : ""} · ${base.label}`,
              level: "urgent",
            };
          }
          if (ticket.etaMinMinutes != null && ticket.etaMaxMinutes != null && props.laneStatus !== "READY") {
            return {
              label: `~${ticket.etaMinMinutes}–${ticket.etaMaxMinutes}m · ${base.label}`,
              level: base.level,
            };
          }
          return base;
        })();
  const role = props.role.trim().toUpperCase().replace(/^ROLE_/, "");
  const canCook = role === "COOK";
  const canServe = role === "WAITER";
  const nextStatus: KitchenStatus | null = props.laneStatus === "QUEUED"
    ? "PREPARING"
    : props.laneStatus === "PREPARING"
      ? "READY"
      : canServe ? "SERVED" : null;
  const canAdvanceItems = canCook || (canServe && props.laneStatus === "READY");
  const hasAdvanceableItems = items.some(
    (item) => (item.kitchenStatus ?? ticket.kitchenStatus) === props.laneStatus && Boolean(item.id),
  );
  const allCanBulkAdvance = canCook && nextStatus !== null && hasAdvanceableItems;
  const pendingItemCount = items.filter((item) => item.id && props.updatingKeys.has(ticket.id + ":" + item.id)).length;
  const isOffline = Boolean(props.isOffline);
  const isBusy = props.isUpdating;
  const servicePoint = getServicePoint(ticket);

  return (
    <article className={"ticket-card ticket-" + props.laneStatus.toLowerCase() + (ticket.cancelledMidPrep || hasCancelledItems ? " ticket-cancelled" : "") + " card-hover " + (age.level ? "ticket-" + age.level : "")}>
      <header className="ticket-header">
        <div className="ticket-heading-main">
          <div className="ticket-title-row">
            <h3>{servicePoint}</h3>
            <span className={"ticket-state " + (ticket.cancelledMidPrep ? "state-cancelled" : "state-" + props.laneStatus.toLowerCase())}>
              {ticket.cancelledMidPrep ? "CANCELLED" : statusLabel(props.laneStatus)}
            </span>
          </div>
          <p className="ticket-meta">
            <strong>{ticket.orderNumber}</strong>
            <span aria-hidden="true">·</span>
            <span>{orderSourceLabel(ticket)}</span>
          </p>
        </div>
        <span className={"ticket-age " + age.level} title={isParcelReady ? "Parcel pickup time remaining" : "Minutes and seconds since the order was placed"}>
          <Clock3 size={14} />{age.label}
        </span>
      </header>

      {ticket.notes?.trim() && (
        <div className="ticket-note"><span className="pin-mark" aria-hidden="true">📌</span><span>{ticket.notes}</span></div>
      )}

      <div className="ticket-items" aria-label="Items in this order">
        {groupKitchenDisplayItems(items).map((item) => {
          const itemBusy =
            Boolean(props.isUpdating) ||
            item.itemIds.some((id) => props.updatingKeys.has(`${ticket.id}:${id}`));
          const pickupHold =
            item.itemIds.length > 0 &&
            item.itemIds.every((id) => ticket.parcelPickupHoldItemIds?.includes(id));
          const showAction =
            !item.isCancelled &&
            canAdvanceItems &&
            nextStatus !== null &&
            item.hasAnyActionableId &&
            !pickupHold;
          return (
            <div className={"ticket-item" + (item.isCancelled ? " is-cancelled" : "")} key={item.key}>
              <div className="item-main">
                <MenuItemImage
                  name={item.name}
                  imageUrl={item.imageUrl}
                  className="ticket-item-image"
                />
                <span className="item-quantity">{item.quantity}<small>x</small></span>
                <div className="item-description">
                  <div className="item-name">{item.name}</div>
                  {!item.isCancelled && (item.stationLabel || (item.etaMinMinutes != null && item.etaMaxMinutes != null) || item.overdue) && (
                    <div
                      className={
                        "item-eta-chip" +
                        (item.overdue && props.laneStatus !== "READY"
                          ? " is-overdue"
                          : props.laneStatus === "READY"
                            ? " is-ready"
                            : "")
                      }
                    >
                      {item.stationLabel ? <span>{item.stationLabel}</span> : null}
                      {item.overdue && props.laneStatus !== "READY" ? (
                        <span>
                          {item.stationLabel ? "· " : ""}LATE{item.overdueMinutes ? ` +${item.overdueMinutes}m` : ""}
                        </span>
                      ) : item.etaMinMinutes != null && item.etaMaxMinutes != null && props.laneStatus !== "READY" ? (
                        <span>
                          {item.stationLabel ? "· " : ""}~{item.etaMinMinutes}–{item.etaMaxMinutes}m
                        </span>
                      ) : null}
                    </div>
                  )}
                  {item.addons.length > 0 && (() => {
                    const comboLines = item.addons.filter((a) => /^Combo:/i.test(a.trim()));
                    const addonLines = item.addons.filter((a) => !/^Combo:/i.test(a.trim()));
                    return (
                      <>
                        {comboLines.length > 0 && (
                          <div className="item-combo-lines">
                            {comboLines.map((line) => line.replace(/\s*\[[A-Z_]+\]/g, "")).join(" · ")}
                          </div>
                        )}
                        {addonLines.length > 0 && (
                          <div className="item-addons">+ {addonLines.join(", ")}</div>
                        )}
                      </>
                    );
                  })()}
                  {item.notes?.trim() && <div className="item-note"><MessageSquareText size={12} /><span>Note: {item.notes}</span></div>}
                  {item.isCancelled && (
                    <div className="item-cancel-reason">Reason: {item.cancelReason ?? ticket.cancelReason ?? "Cancelled by manager"}</div>
                  )}
                </div>
                {item.isCancelled && canCook && item.itemIds.length > 0 ? (
                  <button
                    className="item-action action-cancelled"
                    type="button"
                    aria-label={`Vanish cancelled item ${item.name}`}
                    onClick={() => {
                      for (const id of item.itemIds) {
                        props.onVanishItem(ticket.id, id);
                      }
                    }}
                  >
                    <X size={15} />VANISH
                  </button>
                ) : showAction ? (
                  <button
                    className={"item-action action-" + props.laneStatus.toLowerCase()}
                    type="button"
                    disabled={isOffline}
                    aria-busy={itemBusy || undefined}
                    onClick={async () => {
                      if (itemBusy) return;
                      for (const id of item.itemIds) {
                        await props.onAdvanceItem(ticket, id, nextStatus!);
                      }
                    }}
                  >
                    {props.laneStatus === "PREPARING" ? <Check size={15} /> : props.laneStatus === "READY" ? <Utensils size={15} /> : <ArrowRight size={15} />}
                    {nextStatus === "PREPARING" ? "PREPARING" : nextStatus === "READY" ? "READY" : "SERVED"}
                    {props.laneStatus === "READY" ? <Check size={13} /> : null}
                  </button>
                ) : (
                  <span className={"item-status item-status-" + props.laneStatus.toLowerCase()}>
                    {props.laneStatus === "READY" && !item.isCancelled ? <>READY <Check size={13} /></> : statusLabel(item.isCancelled ? "CANCELLED" : props.laneStatus)}
                  </span>
                )}
              </div>
              {item.isCancelled && (item.cancelReason || ticket.cancelReason) && (
                <div className="item-cancel-reason">Reason: {item.cancelReason || ticket.cancelReason}</div>
              )}
            </div>
          );
        })}
      </div>

      <footer className="ticket-footer">
        {allCanBulkAdvance && (
          <button
            className={"ticket-bulk-action bulk-" + props.laneStatus.toLowerCase()}
            type="button"
            disabled={isOffline}
            aria-busy={isBusy || pendingItemCount > 0 || undefined}
            onClick={() => {
              if (isBusy || pendingItemCount > 0) return;
              props.onAdvanceTicket(ticket, props.laneStatus, nextStatus!);
            }}
          >
            {props.laneStatus === "QUEUED" ? <Play size={16} fill="currentColor" /> : <Check size={16} />}
            {props.laneStatus === "QUEUED" ? "MOVE ALL TO PREPARING" : "MARK ALL READY"}
          </button>
        )}
        {ticket.cancelledMidPrep && canCook && items.some((item) => item.isCancelled) && (
          <button
            className="ticket-bulk-action bulk-cancelled"
            type="button"
            onClick={() => props.onVanishAll(ticket.id)}
          >
            <span aria-hidden="true">×</span> VANISH ALL CANCELLED ITEMS
          </button>
        )}
        {props.laneStatus === "READY" && !ticket.cancelledMidPrep && !hasCancelledItems && (
          <div className="ready-pickup"><span>READY FOR {servicePoint.toUpperCase()} PICKUP</span></div>
        )}
      </footer>
    </article>
  );
}
