import { AlertCircle, Check, LoaderCircle, Search, Utensils, X } from "lucide-react";
import type { MenuItem } from "../Types/kitchen";

interface Props {
  items: MenuItem[];
  search: string;
  onSearchChange: (value: string) => void;
  isLoading: boolean;
  error: string;
  canEdit: boolean;
  updatingIds: Set<string>;
  onToggleAvailability: (item: MenuItem) => void;
}

function formatPrice(price: number | string) {
  const value = typeof price === "number" ? price : Number(price);
  if (!Number.isFinite(value)) return "₹" + String(price);
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value);
}

export function MenuManagement(props: Props) {
  const availableCount = props.items.filter((item) => item.available).length;
  const unavailableCount = props.items.length - availableCount;
  return (
    <main className="menu-main">
      <section className="menu-summary">
        <div>
          <div className="board-eyebrow">CATALOG CONTROL</div>
          <h1>Menu Availability Management</h1>
          <p>Set which dishes are available for QR and waiter ordering.</p>
          {!props.canEdit && <small className="permission-note">Availability changes require a cook or manager account.</small>}
        </div>
        <div className="menu-summary-tools">
          <div className="menu-stat available-stat"><Check size={15} /><span>AVAILABLE</span><strong>{availableCount}</strong></div>
          <div className="menu-stat unavailable-stat"><X size={15} /><span>UNAVAILABLE</span><strong>{unavailableCount}</strong></div>
          <label className="menu-search">
            <Search size={16} />
            <input value={props.search} onChange={(event) => props.onSearchChange(event.target.value)} placeholder="Search dish name..." />
          </label>
        </div>
      </section>
      {props.error && <div className="error-banner" role="alert"><AlertCircle size={18} /><span>{props.error}</span></div>}
      {props.isLoading ? (
        <div className="board-state"><LoaderCircle className="spin" size={28} /><span>Loading menu items…</span></div>
      ) : props.items.length === 0 ? (
        <div className="menu-empty"><Utensils size={25} /><strong>No menu items found</strong><span>Try another search term.</span></div>
      ) : (
        <div className="menu-grid">
          {props.items.map((item) => {
            const busy = props.updatingIds.has(item.id);
            return (
              <article className={"menu-card card-hover " + (item.available ? "" : "menu-card-disabled")} key={item.id}>
                <div className="menu-card-top">
                  <span className="menu-item-icon"><Utensils size={17} /></span>
                  <span className={"availability-badge " + (item.available ? "is-available" : "is-unavailable")}>
                    <i />{item.available ? "Available" : "Unavailable"}
                  </span>
                </div>
                <div className="menu-item-info">
                  <h2>{item.name}</h2>
                  <p>{item.categoryName || "Uncategorized"}{item.kitchenStation && item.kitchenStation !== "ALL" ? " · " + item.kitchenStation.replaceAll("_", " ") : ""}</p>
                </div>
                <div className="menu-card-footer">
                  <strong>{formatPrice(item.price)}</strong>
                  <button
                    className={"availability-toggle " + (item.available ? "toggle-enabled" : "")}
                    type="button"
                    role="switch"
                    aria-checked={item.available}
                    aria-label={item.name + " availability"}
                    title={props.canEdit ? "Change availability" : "A cook or manager account is required to change availability"}
                    disabled={!props.canEdit || busy}
                    onClick={() => props.onToggleAvailability(item)}
                  >
                    {busy ? <span className="mini-spinner" /> : <span />}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
