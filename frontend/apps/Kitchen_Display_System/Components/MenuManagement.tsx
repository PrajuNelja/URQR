import { AlertCircle, ArrowLeft, LoaderCircle, Search, Utensils } from "lucide-react";
import { MenuItemImage } from "./MenuItemImage";
import type { MenuItem } from "../Types/kitchen";

interface Props {
  items: MenuItem[];
  totalItemCount: number;
  search: string;
  onSearchChange: (value: string) => void;
  isLoading: boolean;
  error: string;
  isOnline?: boolean;
  canEdit: boolean;
  updatingIds: Set<string>;
  onToggleAvailability: (item: MenuItem) => void;
  onBack?: () => void;
}

function formatPrice(price: number | string) {
  const value = typeof price === "number" ? price : Number(price);
  if (!Number.isFinite(value)) return "₹" + String(price);
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value);
}

export function MenuManagement(props: Props) {
  const isOnline = props.isOnline !== false;
  return (
    <main className="menu-main">
      <section className="menu-summary">
        <div className="menu-summary-lead">
          {props.onBack && (
            <button
              className="menu-back-btn"
              type="button"
              onClick={props.onBack}
              aria-label="Back to Kitchen Board"
              title="Back to Kitchen Board"
            >
              <ArrowLeft size={18} aria-hidden="true" />
            </button>
          )}
          <div className="menu-summary-copy">
            <div className="board-eyebrow">CATALOG CONTROL</div>
            <h1>Menu Availability Management</h1>
            <p>Set which dishes are available for QR and waiter ordering.</p>
            {!props.canEdit && <small className="permission-note">Availability changes require a cook or manager account.</small>}
          </div>
        </div>
        <div className="menu-summary-tools">
          <div className="menu-stat total-menu-stat"><Utensils size={15} /><span>TOTAL MENU ITEMS</span><strong>{props.totalItemCount}</strong></div>
          <label className="menu-search">
            <Search size={16} />
            <input value={props.search} onChange={(event) => props.onSearchChange(event.target.value)} placeholder="Search dish name..." />
          </label>
        </div>
      </section>
      {isOnline && props.error && <div className="error-banner" role="alert"><AlertCircle size={18} /><span>{props.error}</span></div>}
      {isOnline && props.isLoading && props.items.length === 0 ? (
        <div className="board-state"><LoaderCircle className="spin" size={28} /><span>Loading menu items…</span></div>
      ) : props.items.length === 0 ? (
        <div className="menu-empty"><Utensils size={25} /><strong>No menu items found</strong><span>Try another search term.</span></div>
      ) : (
        <div className="menu-grid">
          {props.items.map((item) => {
            const busy = props.updatingIds.has(item.id);
            return (
              <article className={"menu-card " + (item.available ? "" : "menu-card-disabled")} key={item.id}>
                <div className="menu-card-top">
                  <span className="menu-category">{item.categoryName || "Uncategorized"}</span>
                  <span className={"availability-badge " + (item.available ? "is-available" : "is-unavailable")}>
                    <i />{item.available ? "Available" : "Unavailable"}
                  </span>
                </div>
                <div className="menu-card-body">
                  <div className="menu-item-image-frame">
                    <MenuItemImage
                      name={item.name}
                      imageUrl={item.imageUrl}
                      className="menu-item-image"
                    />
                  </div>
                  <div className="menu-item-info">
                    <h2>{item.name}</h2>
                    <p className="menu-item-price">{formatPrice(item.price)}</p>
                  </div>
                </div>
                <div className="menu-card-footer">
                  <button
                    className={"availability-action " + (item.available ? "is-mark-unavailable" : "is-mark-available")}
                    type="button"
                    aria-label={(item.available ? "Unavailable" : "Available") + ": " + item.name}
                    title={props.canEdit ? "Change availability" : "A cook or manager account is required to change availability"}
                    disabled={!props.canEdit || !isOnline}
                    aria-busy={busy || undefined}
                    onClick={() => {
                      if (busy) return;
                      props.onToggleAvailability(item);
                    }}
                  >
                    {item.available ? "Unavailable" : "Available"}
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
