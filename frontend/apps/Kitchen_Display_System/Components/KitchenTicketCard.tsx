import {
  ArrowRight, Check, Clock3, MessageSquareText, Play, Utensils,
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
  quantity: number;
  notes?: string | null;
  addons: string[];
  itemIds: string[];
  hasAnyActionableId: boolean;
  imageUrl?: string | null;
  isCancelled: boolean;
  cancelReason?: string | null;
}

function groupKitchenDisplayItems(items: KitchenTicket["items"]): GroupedKitchenDisplayItem[] {
  const groups: Array<{
    key: string;
    name: string;
    quantity: number;
    notes?: string | null;
    imageUrl?: string | null;
    cancelReason?: string | null;
    addonCounts: Map<string, number>;
    itemIds: string[];
  }> = [];
  const byKey = new Map<string, number>();

  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx];
    const cleanName = item.name.trim();
    const cleanNotes = item.notes?.trim() ?? "";
    const groupKey = `${cleanName.toLowerCase()}::${cleanNotes}::${item.kitchenStatus}::${item.cancelReason ?? ""}`;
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
        quantity: item.quantity,
        notes: item.notes,
        imageUrl: item.imageUrl,
        cancelReason: item.cancelReason,
        addonCounts,
        itemIds: item.id ? [item.id] : [],
      });
    } else {
      const target = groups[existingIdx];
      target.quantity += item.quantity;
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
    quantity: g.quantity,
    notes: g.notes,
    imageUrl: g.imageUrl,
    isCancelled: g.itemIds.length > 0 && items.some((item) => item.id === g.itemIds[0] && item.kitchenStatus === "CANCELLED"),
    cancelReason: g.cancelReason,
    addons: Array.from(g.addonCounts.entries()).map(([label, count]) =>
      g.quantity > 1 && count < g.quantity ? `${count}× ${label}` : label,
    ),
    itemIds: g.itemIds,
    hasAnyActionableId: g.itemIds.length > 0,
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
    const itemStatus = item.kitchenStatus ?? ticket.kitchenStatus;
    if (itemStatus === props.laneStatus) return true;
    return itemStatus === "CANCELLED" && (item.cancelledFromStatus === props.laneStatus ||
      (!item.cancelledFromStatus && ticket.cancelledMidPrep === (props.laneStatus === "READY" ? "after_prep" : "mid_prep") && props.laneStatus !== "QUEUED"));
  });
  const isParcelReady =
    props.laneStatus === "READY" &&
    getServicePoint(ticket) === "PARCEL" &&
    ticket.parcelReadySince !== undefined;
  const age = ticket.cancelledMidPrep
    ? { label: "Cancelled", level: "urgent" }
    : isParcelReady
      ? parcelReadyCountdown(ticket.parcelReadySince!, props.now)
      : elapsed(ticket, props.now);
  const role = props.role.trim().toUpperCase().replace(/^ROLE_/, "");
  const canCook = role === "COOK";
  const canServe = role === "WAITER";
  const nextStatus: KitchenStatus | null = props.laneStatus === "QUEUED"
    ? "PREPARING"
    : props.laneStatus === "PREPARING"
      ? "READY"
      : canServe ? "SERVED" : null;
  const canAdvanceItems = canCook || (canServe && props.laneStatus === "READY");
  const allCanBulkAdvance = canCook && nextStatus !== null;
  const pendingItemCount = items.filter((item) => item.id && props.updatingKeys.has(ticket.id + ":" + item.id)).length;
  const isOffline = Boolean(props.isOffline);
  const isBusy = props.isUpdating;
  const servicePoint = getServicePoint(ticket);

  return (
    <article className={"ticket-card ticket-" + props.laneStatus.toLowerCase() + " card-hover " + (ticket.cancelledMidPrep ? "ticket-cancelled " : "") + (age.level ? "ticket-" + age.level : "")}>
      <header className="ticket-header">
        <div className="ticket-heading-main">
          <div className="ticket-title-row">
            <h3>{servicePoint}</h3>
            <span className={"ticket-state state-" + (ticket.cancelledMidPrep ? "cancelled" : props.laneStatus.toLowerCase())}>{ticket.cancelledMidPrep ? "CANCELLED" : statusLabel(props.laneStatus)}</span>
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
          const showAction = !item.isCancelled &&
            canAdvanceItems && nextStatus !== null && item.hasAnyActionableId && !pickupHold;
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
                  {item.addons.length > 0 && (
                    <div className="item-addons">+ {item.addons.join(", ")}</div>
                  )}
                  {item.notes?.trim() && <div className="item-note"><MessageSquareText size={12} /><span>Note: {item.notes}</span></div>}
                </div>
                {item.isCancelled && canCook ? (
                  <button
                    className="item-action action-cancelled"
                    type="button"
                    onClick={() => item.itemIds.forEach((id) => props.onVanishItem(ticket.id, id))}
                    aria-label={`Vanish cancelled item ${item.name}`}
                  >
                    <span aria-hidden="true">×</span> VANISH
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
        {props.laneStatus === "READY" && !ticket.cancelledMidPrep && (
          <div className="ready-pickup"><span>READY FOR {servicePoint.toUpperCase()} PICKUP</span></div>
        )}
      </footer>
    </article>
  );
}
