import { AlertCircle, ArrowLeft, Keyboard, LoaderCircle, Search, Utensils, X } from "lucide-react";
import { MenuItemImage } from "../../../components/MenuItemImage";
import type { KitchenPosMenuItem } from "../Hooks/useKitchenPosMenu";

interface KitchenPosMenuViewProps {
  items: KitchenPosMenuItem[];
  totalItemCount: number;
  search: string;
  onSearchChange: (value: string) => void;
  isLoading: boolean;
  error: string;
  isOnline: boolean;
  canEdit: boolean;
  updatingIds: Set<string>;
  onToggleAvailability: (item: KitchenPosMenuItem) => void;
  isKeyboardOpen?: boolean;
  onOpenKeyboard?: () => void;
  onToggleKeyboard?: () => void;
  onBack: () => void;
}

function formatPrice(price: number | string): string {
  const value = typeof price === "number" ? price : Number(price);
  if (!Number.isFinite(value)) return "₹" + String(price);
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(value);
}

export function KitchenPosMenuView({
  items,
  totalItemCount,
  search,
  onSearchChange,
  isLoading,
  error,
  isOnline,
  canEdit,
  updatingIds,
  onToggleAvailability,
  isKeyboardOpen = false,
  onOpenKeyboard,
  onToggleKeyboard,
  onBack,
}: KitchenPosMenuViewProps) {
  return (
    <main className="menu-main">
      <section className="menu-summary">
        <div className="menu-summary-lead">
          <button
            className="menu-back-btn"
            type="button"
            onClick={onBack}
            aria-label="Back to Kitchen Board"
            title="Back to Kitchen Board"
          >
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
          <div className="menu-summary-copy">
            <div className="board-eyebrow">CATALOG CONTROL</div>
            <h1>Menu Availability Management</h1>
            <p>Set which dishes are available for QR and waiter ordering.</p>
            {!canEdit && (
              <small className="permission-note">
                Availability changes require a cook or manager account.
              </small>
            )}
          </div>
        </div>
        <div className="menu-summary-tools">
          <div className="menu-stat total-menu-stat">
            <Utensils size={15} />
            <span>TOTAL MENU ITEMS</span>
            <strong>{totalItemCount}</strong>
          </div>
          <div className="menu-search">
            <Search size={16} aria-hidden="true" />
            <input
              type="text"
              inputMode="none"
              value={search}
              onPointerDown={onOpenKeyboard}
              onFocus={onOpenKeyboard}
              onClick={onOpenKeyboard}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder="Search dish name..."
              aria-label="Search dish name"
            />
            {search && (
              <button
                type="button"
                className="menu-search-clear-btn"
                onClick={() => onSearchChange("")}
                aria-label="Clear dish search"
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
            {onToggleKeyboard && (
              <button
                type="button"
                className={`menu-search-kbd-btn${isKeyboardOpen ? " is-active" : ""}`}
                onClick={onToggleKeyboard}
                aria-label="Toggle touch keyboard for dish search"
                aria-pressed={isKeyboardOpen}
                title="Touch Keyboard"
              >
                <Keyboard size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </section>

      {isOnline && error && (
        <div
          className="inline-flex w-fit max-w-full items-center gap-1.5 mx-auto mb-2 px-2.5 py-1 rounded-full bg-[var(--color-error-bg)] border border-[var(--color-error)]/40 text-[var(--color-error)] text-[11px] font-semibold"
          role="alert"
        >
          <AlertCircle size={13} />
          <span>{error}</span>
        </div>
      )}

      {isOnline && isLoading && items.length === 0 ? (
        <div className="board-state">
          <LoaderCircle className="animate-spin" size={28} />
          <span>Loading menu items…</span>
        </div>
      ) : items.length === 0 ? (
        <div className="menu-empty">
          <Utensils size={25} />
          <strong>No menu items found</strong>
          <span>Try another search term.</span>
        </div>
      ) : (
        <div className="menu-grid">
          {items.map((item) => {
            const busy = updatingIds.has(item.id);
            return (
              <article
                className={`menu-card ${item.available ? "" : "menu-card-disabled"}`}
                key={item.id}
              >
                <div className="menu-card-top">
                  <span className="menu-category">
                    {item.categoryName || "Uncategorized"}
                  </span>
                  <span
                    className={`availability-badge ${item.available ? "is-available" : "is-unavailable"}`}
                  >
                    <i />
                    {item.available ? "Available" : "Unavailable"}
                  </span>
                </div>
                <div className="menu-card-body">
                  <div className="menu-item-image-frame">
                    <MenuItemImage
                      name={item.name}
                      imageUrl={item.imageUrl}
                      alt={item.name}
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
                    className={`availability-action ${item.available ? "is-mark-unavailable" : "is-mark-available"}`}
                    type="button"
                    aria-label={`${item.available ? "Unavailable" : "Available"}: ${item.name}`}
                    title={
                      canEdit
                        ? "Change availability"
                        : "A cook or manager account is required to change availability"
                    }
                    disabled={!canEdit || !isOnline}
                    aria-busy={busy || undefined}
                    onClick={() => {
                      if (busy) return;
                      void onToggleAvailability(item);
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
