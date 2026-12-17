import { AlertCircle, ChefHat, LoaderCircle, MapPin } from "lucide-react";
import { KITCHEN_LANES, KITCHEN_STATIONS, type KitchenStation } from "../Config/kitchenConfig";
import type { KitchenTicket, KitchenLaneStatus, KitchenStatus } from "../Types/kitchen";
import { KitchenTicketCard } from "./KitchenTicketCard";

interface Props {
  tickets: KitchenTicket[];
  isLoading: boolean;
  error: string;
  isConnected: boolean;
  now: number;
  role: string;
  station: KitchenStation;
  onStationChange: (station: KitchenStation) => void;
  updatingKeys: Set<string>;
  onRefresh: () => void;
  onAdvanceItem: (ticket: KitchenTicket, itemId: string, target: KitchenStatus) => void;
  onAdvanceTicket: (ticket: KitchenTicket, from: KitchenStatus, target: KitchenStatus) => void;
}

export function KitchenBoard(props: Props) {
  return (
    <main className="board-main">
      <div className="board-toolbar">
        <label className="station-filter">
          <MapPin size={16} aria-hidden="true" />
          <span>Kitchen station</span>
          <select
            value={props.station}
            onChange={(event) => props.onStationChange(event.target.value as KitchenStation)}
            aria-label="Filter kitchen orders by station"
          >
            {KITCHEN_STATIONS.map((station) => <option key={station.value} value={station.value}>{station.label}</option>)}
          </select>
        </label>
      </div>
      {!props.isConnected && (
        <div className="sync-banner">
          <span className="connection-dot" />
          Live connection is reconnecting. Orders sync automatically every 2 seconds until it recovers.
        </div>
      )}
      {props.role === "WAITER" && (
        <div className="sync-banner" role="status">
          <ChefHat size={16} />
          Waiter view only shows assigned chair orders. Sign in as COOK for this hotel to see manager takeaway orders as PARCEL and update their kitchen status.
        </div>
      )}
      {props.error && (
        <div className="error-banner" role="alert">
          <AlertCircle size={18} /><span>{props.error}</span>
          <button type="button" onClick={props.onRefresh}>Retry</button>
        </div>
      )}
      {props.isLoading ? (
        <div className="board-state"><LoaderCircle className="spin" size={28} /><span>Loading kitchen orders…</span></div>
      ) : (
        <div className="lane-grid">
          {KITCHEN_LANES.map((lane) => {
            const tickets = props.tickets
              .filter((ticket) => ticket.items.some((item) => item.kitchenStatus === lane.status))
              .sort((a, b) => new Date(b.kitchenUpdatedAt ?? b.createdAt).getTime() - new Date(a.kitchenUpdatedAt ?? a.createdAt).getTime());
            const count = tickets.reduce((total, ticket) => total + ticket.items.filter((item) => item.kitchenStatus === lane.status).length, 0);
            return (
              <KitchenLane
                key={lane.status}
                status={lane.status}
                label={lane.label}
                color={lane.color}
                tickets={tickets}
                count={count}
                now={props.now}
                role={props.role}
                updatingKeys={props.updatingKeys}
                onAdvanceItem={props.onAdvanceItem}
                onAdvanceTicket={props.onAdvanceTicket}
              />
            );
          })}
        </div>
      )}
    </main>
  );
}

function KitchenLane(props: {
  status: KitchenLaneStatus;
  label: string;
  color: "blue" | "orange" | "green";
  tickets: KitchenTicket[];
  count: number;
  now: number;
  role: string;
  updatingKeys: Set<string>;
  onAdvanceItem: Props["onAdvanceItem"];
  onAdvanceTicket: Props["onAdvanceTicket"];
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
            role={props.role}
            isUpdating={props.updatingKeys.has(ticket.id + ":bulk")}
            updatingKeys={props.updatingKeys}
            onAdvanceItem={props.onAdvanceItem}
            onAdvanceTicket={props.onAdvanceTicket}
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
