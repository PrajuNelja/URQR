import { useEffect, useId, useRef, useState } from "react";
import type { PublicMenuItem } from "@urqr/types";
import { Minus, Plus, X } from "lucide-react";
import { formatINR } from "../lib/money";
import { MAX_CART_ITEM_QUANTITY } from "../stores/cartStore";

export interface ItemDetailSheetProps {
  item: PublicMenuItem | null;
  onClose: () => void;
  onAddToCart: (
    item: PublicMenuItem,
    options: { quantity: number; notes?: string; addons?: string[] },
  ) => void;
}

function ItemDetailForm({
  item,
  titleId,
  onCloseClick,
  onAddToCart,
}: {
  item: PublicMenuItem;
  titleId: string;
  onCloseClick: () => void;
  onAddToCart: ItemDetailSheetProps["onAddToCart"];
}) {
  const notesId = useId();
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState("");
  const [selectedAddons, setSelectedAddons] = useState<string[]>([]);

  const addonOptions = (item.addons ?? [])
    .filter((addon) => addon.available !== false)
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
    .map((addon) => ({
      key: addon.id,
      name: addon.name,
      priceDeltaPaise: addon.priceDeltaPaise,
    }));

  const selectedAddonDeltaPaise = addonOptions.reduce(
    (sum, opt) =>
      selectedAddons.includes(opt.name) ? sum + opt.priceDeltaPaise : sum,
    0,
  );

  const toggleAddon = (addon: string) => {
    setSelectedAddons((prev) =>
      prev.includes(addon)
        ? prev.filter((entry) => entry !== addon)
        : [...prev, addon],
    );
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!item.available) return;
    onAddToCart(item, {
      quantity,
      notes: notes.trim() || undefined,
      addons: selectedAddons.length > 0 ? selectedAddons : undefined,
    });
    onCloseClick();
  };

  const totalRate = item.cgstRate + item.sgstRate;

  return (
    <form onSubmit={handleSubmit} className="flex flex-col">
      <div className="flex items-start justify-between gap-3 border-b border-[var(--urqr-border)] px-4 py-3.5">
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-[var(--urqr-radius-sm)] border px-1.5 py-0.5 text-[11px] font-semibold ${
                item.veg
                  ? "border-[var(--urqr-veg)]/30 bg-[var(--urqr-veg-bg)] text-[var(--urqr-veg)]"
                  : "border-[var(--urqr-nonveg)]/30 bg-[var(--urqr-nonveg-bg)] text-[var(--urqr-nonveg)]"
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${
                  item.veg ? "bg-[var(--urqr-veg)]" : "bg-[var(--urqr-nonveg)]"
                }`}
              />
              {item.veg ? "Veg" : "Non-Veg"}
            </span>
            <span className="text-xs text-[var(--urqr-text-secondary)]">
              GST {totalRate}%
            </span>
          </div>
          <h1
            id={titleId}
            className="text-base font-bold leading-snug text-[var(--urqr-text)]"
          >
            {item.name}
          </h1>
          <p className="mt-0.5 font-[var(--urqr-font-mono)] text-sm font-bold text-[var(--urqr-primary-active)]">
            {formatINR(item.pricePaise)}
          </p>
        </div>

        <button
          type="button"
          onClick={onCloseClick}
          aria-label="Close item details"
          className="urqr-focus inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] text-[var(--urqr-text)]"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <div className="flex max-h-[52dvh] flex-col gap-4 overflow-y-auto px-4 py-3.5">
        {item.description ? (
          <p className="text-xs leading-relaxed text-[var(--urqr-text-secondary)]">
            {item.description}
          </p>
        ) : null}

        {addonOptions.length > 0 ? (
          <fieldset className="flex flex-col gap-2 border-0 p-0">
            <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--urqr-text-secondary)]">
              Preferences &amp; Add-ons
            </legend>
            <div className="grid grid-cols-2 gap-2">
              {addonOptions.map((addon) => {
                const checked = selectedAddons.includes(addon.name);
                return (
                  <label
                    key={addon.key}
                    className={`flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-[var(--urqr-radius-md)] border px-2.5 py-2 text-xs font-medium ${
                      checked
                        ? "border-[var(--urqr-primary)] bg-[var(--urqr-accent-soft)] text-[var(--urqr-text)]"
                        : "border-[var(--urqr-border)] bg-[var(--urqr-surface-elevated)] text-[var(--urqr-text-secondary)]"
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleAddon(addon.name)}
                        className="h-4 w-4 shrink-0 accent-[var(--urqr-primary)]"
                      />
                      <span className="truncate">{addon.name}</span>
                    </span>
                    {addon.priceDeltaPaise > 0 ? (
                      <span className="shrink-0 font-[var(--urqr-font-mono)] text-[11px] font-bold text-[var(--urqr-primary-active)]">
                        +{formatINR(addon.priceDeltaPaise)}
                      </span>
                    ) : null}
                  </label>
                );
              })}
            </div>
          </fieldset>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor={notesId}
            className="text-xs font-semibold uppercase tracking-wide text-[var(--urqr-text-secondary)]"
          >
            Cooking Instructions (Optional)
          </label>
          <textarea
            id={notesId}
            name="notes"
            rows={2}
            maxLength={240}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Allergies, spice preference, or serving note"
            className="urqr-input min-h-[68px] resize-y text-sm"
          />
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div
          role="group"
          aria-label="Select item quantity"
          className="flex items-center gap-1 rounded-[var(--urqr-radius-md)] border border-[var(--urqr-border-strong)] bg-[var(--urqr-surface)] p-1"
        >
            <button
              type="button"
              aria-label="Decrease sheet quantity"
              disabled={quantity <= 1}
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              className="urqr-focus inline-flex h-11 w-11 items-center justify-center rounded-[var(--urqr-radius-sm)] text-[var(--urqr-text)] disabled:opacity-40"
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>
            <span
              data-testid="sheet-quantity-value"
              className="min-w-[2rem] text-center font-[var(--urqr-font-mono)] text-sm font-bold tabular-nums"
            >
              {quantity}
            </span>
            <button
              type="button"
              aria-label="Increase sheet quantity"
              disabled={quantity >= MAX_CART_ITEM_QUANTITY}
              onClick={() =>
                setQuantity((q) => Math.min(MAX_CART_ITEM_QUANTITY, q + 1))
              }
              className="urqr-focus inline-flex h-11 w-11 items-center justify-center rounded-[var(--urqr-radius-sm)] text-[var(--urqr-text)] disabled:opacity-40"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
        </div>

        <button
          type="submit"
          disabled={!item.available}
          className="urqr-focus min-h-[48px] flex-1 rounded-[var(--urqr-radius-md)] bg-[var(--urqr-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--urqr-on-primary)] disabled:bg-[var(--urqr-disabled-bg)] disabled:text-[var(--urqr-disabled-text)]"
        >
          {item.available
            ? `Add · ${formatINR((item.pricePaise + selectedAddonDeltaPaise) * quantity)}`
            : "Sold Out"}
        </button>
      </div>
    </form>
  );
}

export function ItemDetailSheet({
  item,
  onClose,
  onAddToCart,
}: ItemDetailSheetProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (item) {
      if (!dialog.open) {
        if (typeof dialog.showModal === "function") {
          dialog.showModal();
        } else {
          dialog.setAttribute("open", "");
        }
      }
    } else if (dialog.open || dialog.hasAttribute("open")) {
      if (typeof dialog.close === "function") {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
      }
    }
  }, [item]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = "";
      onClose();
    };

    const handleBackdropClick = (event: MouseEvent) => {
      if ("closedBy" in HTMLDialogElement.prototype) return;
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) {
        if (typeof dialog.close === "function") {
          dialog.close();
        } else {
          dialog.removeAttribute("open");
          onClose();
        }
      }
    };

    dialog.addEventListener("close", handleClose);
    dialog.addEventListener("click", handleBackdropClick);
    return () => {
      dialog.removeEventListener("close", handleClose);
      dialog.removeEventListener("click", handleBackdropClick);
    };
  }, [onClose]);

  const handleCloseClick = () => {
    const dialog = dialogRef.current;
    if (dialog && typeof dialog.close === "function" && dialog.open) {
      dialog.close();
    } else {
      dialog?.removeAttribute("open");
      onClose();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as Record<string, string>)}
      aria-labelledby={titleId}
      data-testid="item-detail-sheet"
      className="urqr-sheet"
    >
      {item ? (
        <ItemDetailForm
          key={item.id}
          item={item}
          titleId={titleId}
          onCloseClick={handleCloseClick}
          onAddToCart={onAddToCart}
        />
      ) : null}
    </dialog>
  );
}
