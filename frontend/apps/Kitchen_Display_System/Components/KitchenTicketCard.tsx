import {
  ArrowRight, Check, Clock3, MessageSquareText, Play, Utensils, X,
} from "lucide-react";
import {
  getServicePoint,
  KITCHEN_AMBER_AFTER_MINUTES,
  KITCHEN_URGENT_AFTER_MINUTES,
} from "../Config/kitchenConfig";
import type { KitchenTicket, KitchenLaneStatus, KitchenStatus } from "../Types/kitchen";

interface Props {
  ticket: KitchenTicket;
  laneStatus: KitchenLaneStatus;
  now: number;
  role: string;
  isUpdating: boolean;
  updatingKeys: Set<string>;
  onAdvanceItem: (ticket: KitchenTicket, itemId: string, target: KitchenStatus) => void;
  onAdvanceTicket: (ticket: KitchenTicket, from: KitchenStatus, target: KitchenStatus) => void;
  onVanishItem: (ticketId: string, itemId: string) => void;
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

function statusLabel(status: KitchenStatus | undefined) {
  return status?.replace("_", " ") ?? "QUEUED";
}

function orderSourceLabel(orderSource: string | null | undefined) {
  switch (orderSource?.trim().toUpperCase()) {
    case "WAITER":
      return "Waiter";
    case "QR_CUSTOMER":
      return "Customer";
    case "POS":
    default:
      return "POS";
  }
}

export function KitchenTicketCard(props: Props) {
  const ticket = props.ticket;
  const items = ticket.items.filter((item) =>
    item.kitchenStatus === props.laneStatus ||
    (item.kitchenStatus === "CANCELLED" && (
      item.cancelledFromStatus === props.laneStatus ||
      (!item.cancelledFromStatus && ticket.cancelledMidPrep === (props.laneStatus === "READY" ? "after_prep" : "mid_prep") && props.laneStatus !== "QUEUED")
    )),
  );
  const age = elapsed(ticket, props.now);
  const hasCancelledItems = items.some((item) => item.kitchenStatus === "CANCELLED");
  const canCook = props.role === "COOK";
  const canServe = props.role === "WAITER";
  const nextStatus: KitchenStatus | null = props.laneStatus === "QUEUED"
    ? "PREPARING"
    : props.laneStatus === "PREPARING"
      ? "READY"
      : canServe ? "SERVED" : null;
  const canAdvanceItems = canCook || (canServe && props.laneStatus === "READY");
  const allCanBulkAdvance = canCook && nextStatus !== null;
  const hasAdvanceableItems = items.some((item) => item.kitchenStatus === props.laneStatus && Boolean(item.id));
  const pendingItemCount = items.filter((item) => item.id && props.updatingKeys.has(ticket.id + ":" + item.id)).length;
  const isBusy = props.isUpdating || pendingItemCount > 0;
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
            <span>{orderSourceLabel(ticket.orderSource)}</span>
          </p>
        </div>
        <span className={"ticket-age " + age.level} title="Minutes and seconds since the order was placed">
          <Clock3 size={14} />{age.label}
        </span>
      </header>

      {ticket.notes?.trim() && (
        <div className="ticket-note"><span className="pin-mark" aria-hidden="true">📌</span><span>{ticket.notes}</span></div>
      )}

      <div className="ticket-items" aria-label="Items in this order">
        {items.map((item, index) => {
          const itemKey = ticket.id + ":" + (item.id ?? index);
          const itemBusy = props.updatingKeys.has(itemKey) || props.isUpdating;
          const isCancelledItem = item.kitchenStatus === "CANCELLED";
          const showAction = !isCancelledItem && item.kitchenStatus === props.laneStatus && canAdvanceItems && nextStatus !== null && Boolean(item.id);
          return (
            <div className={"ticket-item" + (isCancelledItem ? " is-cancelled" : "")} key={item.id ?? item.name + index}>
              <div className="item-main">
                <span className="item-quantity">{item.quantity}<small>x</small></span>
                <div className="item-description">
                  <div className="item-name">{item.name}</div>
                  {(item.addons?.length ?? 0) > 0 && (
                    <div className="item-addons">+ {item.addons?.join(", ")}</div>
                  )}
                  {item.notes?.trim() && <div className="item-note"><MessageSquareText size={12} /><span>Note: {item.notes}</span></div>}
                  {isCancelledItem && (
                    <div className="item-cancel-reason">Reason: {item.cancelReason ?? ticket.cancelReason ?? "Cancelled by manager"}</div>
                  )}
                </div>
                {isCancelledItem && item.id ? (
                  <button
                    className="item-action action-cancelled"
                    type="button"
                    aria-label={`Vanish cancelled ${item.name}`}
                    onClick={() => props.onVanishItem(ticket.id, item.id!)}
                  >
                    <X size={15} />VANISH
                  </button>
                ) : showAction ? (
                  <button
                    className={"item-action action-" + props.laneStatus.toLowerCase()}
                    type="button"
                    disabled={itemBusy}
                    onClick={() => props.onAdvanceItem(ticket, item.id!, nextStatus!)}
                  >
                    {itemBusy ? <span className="mini-spinner" /> : props.laneStatus === "PREPARING" ? <Check size={15} /> : props.laneStatus === "READY" ? <Utensils size={15} /> : <ArrowRight size={15} />}
                    {itemBusy ? "Saving" : nextStatus === "PREPARING" ? "PREPARING" : nextStatus === "READY" ? "READY" : "SERVED"}
                    {props.laneStatus === "READY" && !itemBusy ? <Check size={13} /> : null}
                  </button>
                ) : (
                  <span className={"item-status item-status-" + props.laneStatus.toLowerCase()}>
                    {props.laneStatus === "READY" ? <>READY <Check size={13} /></> : statusLabel(props.laneStatus)}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <footer className="ticket-footer">
        {allCanBulkAdvance && hasAdvanceableItems && (
          <button
            className={"ticket-bulk-action bulk-" + props.laneStatus.toLowerCase()}
            type="button"
            disabled={isBusy}
            onClick={() => props.onAdvanceTicket(ticket, props.laneStatus, nextStatus!)}
          >
            {isBusy ? <span className="mini-spinner" /> : props.laneStatus === "QUEUED" ? <Play size={16} fill="currentColor" /> : <Check size={16} />}
            {isBusy ? "UPDATING ITEMS…" : props.laneStatus === "QUEUED" ? "MOVE ALL TO PREPARING" : "MARK ALL READY"}
          </button>
        )}
        {props.laneStatus === "READY" && !ticket.cancelledMidPrep && (
          <div className="ready-pickup"><span>READY FOR {servicePoint.toUpperCase()} PICKUP</span></div>
        )}
      </footer>
    </article>
  );
}
