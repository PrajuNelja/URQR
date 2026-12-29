import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { AlertCircle, Check, ChefHat, ChevronDown, LoaderCircle, Search, WifiOff, X } from "lucide-react";
import { KITCHEN_LANES, KITCHEN_STATIONS, type KitchenStation } from "../Config/kitchenConfig";
import type { KitchenCancelledAlert, KitchenTicket, KitchenLaneStatus, KitchenStatus } from "../Types/kitchen";
import { KitchenTicketCard } from "./KitchenTicketCard";

interface Props {
  tickets: KitchenTicket[];
  isLoading: boolean;
  error: string;
  isOnline?: boolean;
  isConnected: boolean;
  now: number;
  serverNow?: number;
  role: string;
  station: KitchenStation;
  onStationChange: (station: KitchenStation) => void;
  updatingKeys: Set<string>;
  onRefresh: () => void;
  onAdvanceItem: (ticket: KitchenTicket, itemId: string, target: KitchenStatus) => void;
  onAdvanceTicket: (ticket: KitchenTicket, from: KitchenStatus, target: KitchenStatus) => void;
  onVanishItem: (ticketId: string, itemId: string) => void;
  onVanishAll: (ticketId: string) => void;
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  cancelledAlert: KitchenCancelledAlert | null;
  onDismissCancelledAlert: () => void;
}

function itemBelongsToLane(ticket: KitchenTicket, item: KitchenTicket["items"][number], laneStatus: KitchenLaneStatus) {
  const itemStatus = item.kitchenStatus ?? ticket.kitchenStatus;
  if (itemStatus === laneStatus) return true;
  if (itemStatus !== "CANCELLED") return false;
  if (item.cancelledFromStatus) return item.cancelledFromStatus === laneStatus;
  return ticket.cancelledMidPrep === (laneStatus === "READY" ? "after_prep" : "mid_prep") && laneStatus !== "QUEUED";
}

export function KitchenBoard(props: Props) {
  const isOnline = props.isOnline !== false;
  return (
    <main className="board-main">
      <div className="board-toolbar">
        <label className="kitchen-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            value={props.searchQuery}
            onChange={(event) => props.onSearchQueryChange(event.target.value)}
            placeholder="Search orders or items..."
            aria-label="Search kitchen orders or items"
          />
          {props.searchQuery && (
            <button type="button" onClick={() => props.onSearchQueryChange("")} aria-label="Clear kitchen search">
              <X size={15} />
            </button>
          )}
        </label>
        <StationSelector station={props.station} onStationChange={props.onStationChange} />
      </div>
      {!isOnline ? (
        <div className="sync-banner offline-banner" role="status" data-testid="kds-offline-banner">
          <WifiOff size={14} aria-hidden="true" />
          <span>Offline mode — showing cached kitchen orders. Updates are paused until back online.</span>
        </div>
      ) : (
        !props.isConnected && (
          <div className="sync-banner">
            <span className="connection-dot" />
            Live connection is reconnecting. Orders sync automatically every 2 seconds until it recovers.
          </div>
        )
      )}
      {props.role === "WAITER" && (
        <div className="sync-banner" role="status">
          <ChefHat size={16} />
          Waiter view only shows assigned chair orders. Sign in as COOK for this hotel to see manager takeaway orders as PARCEL and update their kitchen status.
        </div>
      )}
      {isOnline && props.error && (
        <div className="error-banner" role="alert">
          <AlertCircle size={18} /><span>{props.error}</span>
          <button type="button" onClick={props.onRefresh}>Retry</button>
        </div>
      )}
      {props.cancelledAlert && (
        <div className="kitchen-cancelled-banner" role="alert" aria-live="assertive">
          <AlertCircle size={16} aria-hidden="true" />
          <strong>Order #{props.cancelledAlert.orderNumber} cancelled</strong>
          {props.cancelledAlert.reason && <span>Reason: {props.cancelledAlert.reason}</span>}
          <button type="button" onClick={props.onDismissCancelledAlert}>Dismiss</button>
        </div>
      )}
      {isOnline && props.isLoading && props.tickets.length === 0 ? (
        <div className="board-state"><LoaderCircle className="spin" size={28} /><span>Loading kitchen orders…</span></div>
      ) : props.searchQuery.trim() && props.tickets.length === 0 ? (
        <div className="board-state kitchen-search-empty" data-testid="kitchen-search-empty">
          <Search size={25} aria-hidden="true" />
          <strong>No orders or items match this search</strong>
          <span>Try a different order number, chair, item, or customer name.</span>
          <button type="button" onClick={() => props.onSearchQueryChange("")}>Clear search</button>
        </div>
      ) : (
        <div className="lane-grid">
          {KITCHEN_LANES.map((lane) => {
            const tickets = props.tickets
              .filter((ticket) => ticket.items.some((item) => itemBelongsToLane(ticket, item, lane.status)))
              .sort((a, b) => new Date(b.kitchenUpdatedAt ?? b.createdAt).getTime() - new Date(a.kitchenUpdatedAt ?? a.createdAt).getTime());
            const count = tickets.reduce((total, ticket) => total + ticket.items.filter((item) => itemBelongsToLane(ticket, item, lane.status)).length, 0);
            return (
              <KitchenLane
                key={lane.status}
                status={lane.status}
                label={lane.label}
                color={lane.color}
                tickets={tickets}
                count={count}
                now={props.now}
                serverNow={props.serverNow}
                role={props.role}
                isOffline={!isOnline}
                updatingKeys={props.updatingKeys}
                onAdvanceItem={props.onAdvanceItem}
                onAdvanceTicket={props.onAdvanceTicket}
                onVanishItem={props.onVanishItem}
                onVanishAll={props.onVanishAll}
              />
            );
          })}
        </div>
      )}
    </main>
  );
}

function StationSelector(props: {
  station: KitchenStation;
  onStationChange: (station: KitchenStation) => void;
}) {
  const selectedIndex = Math.max(0, KITCHEN_STATIONS.findIndex((option) => option.value === props.station));
  const selectedStation = KITCHEN_STATIONS[selectedIndex];
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(selectedIndex);
  const selectorRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!isOpen) return;
    const closeWhenOutside = (event: PointerEvent) => {
      if (!selectorRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener("pointerdown", closeWhenOutside);
    return () => document.removeEventListener("pointerdown", closeWhenOutside);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) optionRefs.current[activeIndex]?.focus();
  }, [activeIndex, isOpen]);

  useEffect(() => {
    if (!isOpen) setActiveIndex(selectedIndex);
  }, [isOpen, selectedIndex]);

  const chooseStation = (station: KitchenStation) => {
    props.onStationChange(station);
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) return;
    event.preventDefault();
    if (isOpen) {
      setIsOpen(false);
    } else {
      setActiveIndex(selectedIndex);
      setIsOpen(true);
    }
  };

  const handleOptionKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowDown") nextIndex = (index + 1) % KITCHEN_STATIONS.length;
    if (event.key === "ArrowUp") nextIndex = (index - 1 + KITCHEN_STATIONS.length) % KITCHEN_STATIONS.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = KITCHEN_STATIONS.length - 1;

    if (nextIndex !== null) {
      event.preventDefault();
      setActiveIndex(nextIndex);
      optionRefs.current[nextIndex]?.focus();
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      chooseStation(KITCHEN_STATIONS[index].value);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setIsOpen(false);
      triggerRef.current?.focus();
    } else if (event.key === "Tab") {
      setIsOpen(false);
    }
  };

  return (
    <div className={"station-filter" + (isOpen ? " is-open" : "")} ref={selectorRef}>
      <button
        className="station-select-trigger"
        type="button"
        ref={triggerRef}
        aria-label={`Kitchen station: ${selectedStation.label}`}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls="kitchen-station-options"
        onClick={() => {
          if (isOpen) setIsOpen(false);
          else {
            setActiveIndex(selectedIndex);
            setIsOpen(true);
          }
        }}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className="station-select-current">
          <span className={"station-dot station-dot-" + selectedStation.value.toLowerCase().replaceAll("_", "-")} aria-hidden="true" />
          <span className="station-select-current-label">{selectedStation.label}</span>
        </span>
        <ChevronDown className="station-select-chevron" size={16} aria-hidden="true" />
      </button>
      {isOpen && (
        <div
          className="station-select-menu"
          id="kitchen-station-options"
          role="listbox"
          aria-label="Kitchen station options"
        >
          <div className="station-select-menu-heading">Filter orders by station</div>
          {KITCHEN_STATIONS.map((option, index) => {
            const selected = option.value === props.station;
            return (
              <button
                className={"station-option" + (index === activeIndex ? " is-active" : "") + (selected ? " is-selected" : "")}
                key={option.value}
                id={`kitchen-station-option-${option.value.toLowerCase()}`}
                type="button"
                role="option"
                aria-selected={selected}
                tabIndex={index === activeIndex ? 0 : -1}
                ref={(element) => { optionRefs.current[index] = element; }}
                onFocus={() => setActiveIndex(index)}
                onClick={() => chooseStation(option.value)}
                onKeyDown={(event) => handleOptionKeyDown(event, index)}
              >
                <span className={"station-dot station-dot-" + option.value.toLowerCase().replaceAll("_", "-")} aria-hidden="true" />
                <span>{option.label}</span>
                {selected && <Check className="station-option-check" size={16} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function KitchenLane(props: {
  status: KitchenLaneStatus;
  label: string;
  color: "blue" | "orange" | "green";
  tickets: KitchenTicket[];
  count: number;
  now: number;
  serverNow?: number;
  role: string;
  isOffline?: boolean;
  updatingKeys: Set<string>;
  onAdvanceItem: Props["onAdvanceItem"];
  onAdvanceTicket: Props["onAdvanceTicket"];
  onVanishItem: Props["onVanishItem"];
  onVanishAll: Props["onVanishAll"];
}) {
  return (
    <section
      className={"lane lane-" + props.color}
      aria-label={props.label + " orders"}
    >
      <header className="lane-header">
        <div className="lane-title"><span className="lane-indicator" /><h2>{props.label}</h2></div>
        <span className="lane-count">{props.count}</span>
      </header>
      <div className="lane-content">
        {props.tickets.length ? props.tickets.map((ticket) => (
          <KitchenTicketCard
            key={ticket.id}
            ticket={ticket}
            laneStatus={props.status}
            now={props.now}
            serverNow={props.serverNow}
            role={props.role}
            isUpdating={props.updatingKeys.has(ticket.id + ":bulk")}
            isOffline={props.isOffline}
            updatingKeys={props.updatingKeys}
            onAdvanceItem={props.onAdvanceItem}
            onAdvanceTicket={props.onAdvanceTicket}
            onVanishItem={props.onVanishItem}
            onVanishAll={props.onVanishAll}
          />
        )) : (
          <div className="lane-empty">
            <ChefHat size={22} />
            <span>No orders in {props.label.toLowerCase()}</span>
          </div>
        )}
      </div>
    </section>
  );
}
