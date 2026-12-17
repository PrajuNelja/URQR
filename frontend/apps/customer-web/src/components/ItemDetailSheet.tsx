import { useEffect, useId, useRef, useState } from "react";
import type { PublicMenuItem } from "@urqr/types";
import { Minus, Plus, X } from "lucide-react";
import { formatINR } from "../lib/money";
import { MAX_CART_ITEM_QUANTITY } from "../stores/cartStore";
import { StitchDishThumb } from "./stitch/StitchDishThumb";

const SUGGESTED_ADDONS = [
  { label: "Extra Ghee", pricePaise: 0 },
  { label: "Extra Chutney", pricePaise: 0 },
  { label: "Less Spicy", pricePaise: 0 },
  { label: "No Onion / Garlic", pricePaise: 0 },
] as const;
export interface ItemDetailSheetProps {
  item: PublicMenuItem | null;
  onClose: () => void;
  onAddToCart: (
    item: PublicMenuItem,
    options: {
      quantity: number;
      notes?: string;
      addons?: string[];
      addonPricePaise?: number;
    },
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

  const availableAddons =
    item.addons && item.addons.length > 0
      ? item.addons
          .filter((entry) => entry.available)
          .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
          .map((entry) => ({
            label: entry.name,
            pricePaise: entry.priceDeltaPaise,
          }))
      : SUGGESTED_ADDONS.map((entry) => ({
          label: entry.label,
          pricePaise: entry.pricePaise,
        }));

  const toggleAddon = (addon: string) => {
    setSelectedAddons((prev) =>
      prev.includes(addon)
        ? prev.filter((entry) => entry !== addon)
        : [...prev, addon],
    );
  };

  const totalRate = item.cgstRate + item.sgstRate;
  const addonsTotalPaise = selectedAddons.reduce((sum, label) => {
    const match = availableAddons.find((entry) => entry.label === label);
    return sum + (match?.pricePaise ?? 0);
  }, 0);
  const unitWithAddonsPaise = item.pricePaise + addonsTotalPaise;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!item.available) return;
    onAddToCart(item, {
      quantity,
      notes: notes.trim() || undefined,
      addons: selectedAddons.length > 0 ? selectedAddons : undefined,
      addonPricePaise: addonsTotalPaise,
    });
    onCloseClick();
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="relative flex flex-col overflow-hidden rounded-[28px] bg-gradient-to-br from-[#FFF8EC] via-[#FFFCF7] to-[#F3E5D2] shadow-[0_18px_50px_rgba(55,35,19,0.28)]"
    >
      <div className="flex justify-center pt-2 pb-0">
        <div className="h-1.5 w-12 rounded-full bg-[#D9C5AB]" />
      </div>

      <div className="relative isolate overflow-hidden px-6 pt-1 pb-3">
        <div
          className="pointer-events-none absolute right-0 top-0 h-[168px] w-[52%] overflow-hidden rounded-tr-[28px]"
          style={{
            WebkitMaskImage:
              "linear-gradient(135deg, transparent 10%, rgba(0,0,0,0.45) 45%, rgba(0,0,0,1) 82%)",
            maskImage:
              "linear-gradient(135deg, transparent 10%, rgba(0,0,0,0.45) 45%, rgba(0,0,0,1) 82%)",
          }}
        >
          <StitchDishThumb
            name={item.name}
            veg={item.veg}
            size="md"
            className="h-full w-full opacity-85"
          />
          <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#FFF8EC] via-[#FFF8EC]/50 to-transparent" />
        </div>

        <button
          type="button"
          onClick={onCloseClick}
          aria-label="Close item details"
          className="urqr-focus absolute right-2 top-2 z-20 inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/80 bg-white/90 text-[#493628] shadow-md backdrop-blur-md"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="relative z-10 min-h-[112px] w-[78%] pt-3">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border border-[#D9E4C9] bg-[#F3F8E9]/95 px-2.5 py-1 text-[11px] font-bold ${
                item.veg
                  ? "text-[#47733B]"
                  : "border-[#E8C8B9] bg-[#FFF0E9] text-[#A34C32]"
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${
                  item.veg ? "bg-[#47733B]" : "bg-[#A34C32]"
                }`}
              />
              {item.veg ? "Veg" : "Non-Veg"}
            </span>
            <span className="text-[12px] font-medium text-[#514337]">
              GST {totalRate}%
            </span>
          </div>

          <h1
            id={titleId}
            className="text-[20px] font-bold leading-[1.2] tracking-tight text-[#261D16]"
          >
            {item.name}
          </h1>

          <p className="mt-2 font-[var(--urqr-font-mono)] text-[18px] font-bold text-[#92501F]">
            {formatINR(unitWithAddonsPaise)}
          </p>
        </div>

        {item.description ? (
          <p className="relative z-10 mt-2 text-[14px] leading-[1.4] text-[#342A22]">
            {item.description}
          </p>
        ) : null}
      </div>
      <div className="flex max-h-[48dvh] flex-col gap-3 overflow-y-auto px-6 py-2">
        <fieldset className="flex flex-col gap-2 border-0 p-0">
          <legend className="mb-1 text-[12px] font-bold uppercase tracking-[0.02em] text-[#30251D]">
            Preferences &amp; Add-ons
          </legend>

          <div className="grid grid-cols-2 gap-2">
            {availableAddons.map((addon) => {
              const checked = selectedAddons.includes(addon.label);

              return (
                <label
                  key={addon.label}
                  className={`flex min-h-[44px] cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2 text-[13px] font-medium transition-all ${
                    checked
                      ? "bg-[#F4DFC4] text-[#80451F] ring-1 ring-[#C58B55]"
                      : "bg-[#FBF4E9]/90 text-[#302820] hover:bg-[#F5E8D5]"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <input
                      type="checkbox"
                      aria-label={addon.label}
                      checked={checked}
                      onChange={() => toggleAddon(addon.label)}
                      className="h-4 w-4 shrink-0 accent-[var(--urqr-primary)]"
                    />
                    <span className="truncate">{addon.label}</span>
                  </span>
                  <span className="shrink-0 font-[var(--urqr-font-mono)] text-[11px] font-semibold text-[#92501F]">
                    {addon.pricePaise > 0 ? `+${formatINR(addon.pricePaise)}` : "Free"}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="flex flex-col gap-2">
          <label
            htmlFor={notesId}
            className="text-[12px] font-bold uppercase tracking-[0.02em] text-[#30251D]"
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
            className="urqr-input min-h-[54px] resize-y rounded-xl border-[#DED3C6] bg-white/75 text-sm placeholder:text-[#A99D91]"
          />
        </div>
      </div>

      <div className="sticky bottom-0 flex items-center gap-3 border-t border-[#E7D6C1] bg-gradient-to-r from-[#FFF8EC] to-[#F5E7D5] px-6 py-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-5px_18px_rgba(92,57,25,0.06)]">
        <div
          role="group"
          aria-label="Select item quantity"
          className="flex h-[50px] w-[150px] shrink-0 items-center justify-between gap-1 rounded-2xl border border-[#E4D2BC] bg-[#FFF4E2] px-2 py-1"
        >
          <button
            type="button"
            aria-label="Decrease sheet quantity"
            disabled={quantity <= 1}
            onClick={() => setQuantity((q) => Math.max(1, q - 1))}
            className="urqr-focus inline-flex h-10 w-9 items-center justify-center rounded-xl text-[#68482E] disabled:opacity-40"
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
          </button>
          <span
            data-testid="sheet-quantity-value"
            className="min-w-[1.5rem] text-center font-[var(--urqr-font-mono)] text-sm font-bold tabular-nums text-[#493628]"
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
            className="urqr-focus inline-flex h-10 w-9 items-center justify-center rounded-xl text-[#68482E] disabled:opacity-40"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <button
          type="submit"
          disabled={!item.available}
          className="urqr-focus h-[50px] min-h-[50px] flex-1 rounded-2xl bg-gradient-to-r from-[#A45E2B] to-[#87451F] px-4 py-2.5 text-sm font-bold text-white shadow-[0_5px_12px_rgba(132,69,31,0.22)] transition hover:brightness-105 disabled:bg-[var(--urqr-disabled-bg)] disabled:text-[var(--urqr-disabled-text)]"
        >
          {item.available ? <>Add<span className="inline-block w-1.5" />{formatINR(unitWithAddonsPaise * quantity)}</> : "Sold Out"}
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
