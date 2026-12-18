import { X } from "lucide-react";
import { IconButton } from "../Buttons/IconButton";
import { QuantityStepper } from "../DataTable/QuantityStepper";
import { formatINR } from "../../lib/money";

interface CartItemRowProps {
  productName: string;
  unitPricePaise: number;
  quantity: number;
  note?: string;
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
  onNoteChange,
  maxQuantity = 15, // <--- Limit hardcoded to 15
  isActive = false,
  onSelect,
  onQuantityChange,
  onRemove,
}: CartItemRowProps) {
  return (
    <div
      className={`pos-cart-row ${isActive ? "pos-cart-row--active" : ""}`.trim()}
      data-active-cart-item={isActive ? "true" : undefined}
      onClick={onSelect}
    >
      <div className="pos-cart-row__thumbnail" aria-hidden="true" />

      <div className="pos-cart-row__info">
        <h4 title={productName}>{productName}</h4>
        <span>{formatINR(unitPricePaise)} / unit</span>
        {onNoteChange ? (
          <textarea
            aria-label={`Kitchen note for ${productName}`}
            value={note}
            maxLength={500}
            rows={2}
            placeholder="Add a note for the kitchen..."
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => onNoteChange(event.target.value)}
            className="mt-2 w-full resize-y rounded-md border border-border bg-surface px-2 py-1.5 text-xs text-text placeholder:text-text-secondary focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        ) : null}
      </div>

      <div className="pos-cart-row__controls">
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
          onClick={onRemove}
        />
      </div>
    </div>
  );
}
