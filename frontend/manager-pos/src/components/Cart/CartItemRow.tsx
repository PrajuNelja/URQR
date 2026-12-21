import { X } from "lucide-react";
import { IconButton } from "../Buttons/IconButton";
import { QuantityStepper } from "../DataTable/QuantityStepper";
import { formatINR } from "../../lib/money";

interface CartItemAddonBadge {
  id: string;
  name: string;
  priceDelta?: number;
  count?: number;
}

interface CartItemRowProps {
  productName: string;
  unitPricePaise: number;
  quantity: number;
  note?: string;
  selectedAddons?: CartItemAddonBadge[];
  onNoteChange?: (note: string) => void;
  // Defaulting to 15 here, but you can override it if a specific item has less stock
  maxQuantity?: number;
  isActive?: boolean;
  onSelect?: () => void;
  onQuantityChange: (value: number) => void;
  onRemove: () => void;
}

export function CartItemRow({
  productName,
  unitPricePaise,
  quantity,
  note = "",
  selectedAddons = [],
  onNoteChange,
  maxQuantity = 15, // <--- Limit hardcoded to 15
  isActive = false,
  onSelect,
  onQuantityChange,
  onRemove,
}: CartItemRowProps) {
  const cleanNote = note.trim();
  const showReadOnlyMeta =
    !onNoteChange && (selectedAddons.length > 0 || cleanNote.length > 0);

  return (
    <div
      className={`pos-cart-row ${isActive ? "pos-cart-row--active" : ""}`.trim()}
      data-active-cart-item={isActive ? "true" : undefined}
      onClick={onSelect}
    >
      <div className="pos-cart-row__main flex items-center gap-2.5 w-full min-w-0">
        <div className="pos-cart-row__thumbnail" aria-hidden="true" />

        <div className="pos-cart-row__info min-w-0 flex-1">
          <h4 title={productName} className="truncate">{productName}</h4>
          <span>{formatINR(unitPricePaise)} / unit</span>
        </div>

        <div className="pos-cart-row__controls flex items-center gap-1.5 shrink-0">
          <QuantityStepper
            value={quantity}
            min={1} // <--- Cannot go below 1
            max={maxQuantity} // <--- Cannot go above 15
            size="sm"
            onChange={onQuantityChange}
          />

          <IconButton
            label={`Remove ${productName}`}
            icon={<X size={16} />}
            variant="ghost"
            size="sm"
            className="pos-cart-row__remove !h-7 !w-7 shrink-0 inline-flex items-center justify-center !p-0"
            onClick={onRemove}
          />
        </div>
      </div>

      {showReadOnlyMeta ? (
        <div
          data-testid="cart-row-addons-summary"
          className="mt-1.5 flex flex-wrap items-center gap-1.5"
        >
          {selectedAddons.map((addon) => (
            <span
              key={addon.id}
              className="inline-flex items-center rounded-md border border-[#DFD2BE] bg-[#F4ECE0] px-2 py-0.5 text-[11px] font-medium text-[#5C3D26] dark:border-[#4A3B2E] dark:bg-[#2F241B] dark:text-[#E5D3BD]"
            >
              +{" "}
              {addon.count !== undefined && addon.count < quantity
                ? `${addon.count}× ${addon.name}`
                : addon.name}
            </span>
          ))}
          {cleanNote ? (
            <span className="inline-flex items-center rounded-md border border-[#E5DEC9] bg-white/80 px-2 py-0.5 text-[11px] italic text-[#6E5F51] dark:border-[#3D3026] dark:bg-[#1E1712] dark:text-[#BFAEA0]">
              Note: {cleanNote}
            </span>
          ) : null}
        </div>
      ) : null}

      {onNoteChange ? (
        <div className="pos-cart-row__note w-full mt-2">
          <textarea
            aria-label={`Kitchen note for ${productName}`}
            value={note}
            maxLength={500}
            rows={2}
            placeholder="Add a note for the kitchen..."
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => onNoteChange(event.target.value)}
            className="w-full resize-none rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs text-text placeholder:text-text-secondary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>
      ) : null}
    </div>
  );
}
