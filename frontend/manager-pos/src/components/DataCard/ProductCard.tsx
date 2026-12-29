
import { Button } from "../Buttons/Button";
import { StatusBadge } from "../StatusBadge/StatusBadge";
import { Card } from "./Card";
import { formatINR } from "../../lib/money";
import { MenuItemImage } from "../MenuItemImage";

export type StockState =
  | "in-stock"
  | "low-stock"
  | "sold-out";

interface ProductCardProps {
  name: string;
  pricePaise: number;
  originalPricePaise?: number;
  promoBadge?: string | null;
  scheduleNotice?: string | null;
  unavailableReason?: string | null;
  imageUrl?: string;
  stockState?: StockState;
  stock?: number;
  inCartQuantity?: number;
  maxQuantity?: number;
  onAdd: () => void | Promise<void>;
  previewHover?: boolean;
  compact?: boolean;
  className?: string;
  isLoading?: boolean;
}

export function ProductCard({
  name,
  pricePaise,
  originalPricePaise,
  promoBadge,
  scheduleNotice,
  unavailableReason,
  imageUrl,
  stockState,
  stock,
  inCartQuantity = 0,
  maxQuantity = 15,
  onAdd,
  previewHover = false,
  compact = false,
  className = "",
  isLoading = false,
}: ProductCardProps) {
  const soldOut = stockState === "sold-out";
  const inOrder = inCartQuantity > 0;
  const maxed = inCartQuantity >= maxQuantity;

  const state = soldOut
    ? "sold-out"
    : inOrder
      ? "active"
      : previewHover
        ? "hover"
        : "default";

  const qtyLabel =
    inCartQuantity >= 5
      ? "5+"
      : String(inCartQuantity);

  const stockLabel =
    stockState === "in-stock"
      ? stock !== undefined
        ? `${stock} in stock`
        : "In stock"
      : stockState === "low-stock"
        ? stock !== undefined
          ? `Only ${stock} left`
          : "Low stock"
        : "Sold out";

  const stockVariant =
    stockState === "in-stock"
      ? "success"
      : stockState === "low-stock"
        ? "warning"
        : "error";

  // ADD HANDLER
  const handleAddClick = (
    e: React.MouseEvent<HTMLButtonElement | HTMLDivElement>
  ) => {
    e.stopPropagation();

    if (soldOut || maxed || isLoading) return;

    onAdd();
  };

  return (
    <Card
      padding="none"
      role="button"
      tabIndex={soldOut || maxed || isLoading ? -1 : 0}
      onClick={handleAddClick}
      className={[
        "pos-product-card",
        `pos-product-card--${state}`,
        compact ? "pos-product-card--compact" : "",
        "cursor-pointer",

        // LOADING CARD DESIGN
        isLoading
          ? "!border-2 !border-[#8B5E3C] !bg-[#F5E7D4]"
          : "",

        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {/* PRODUCT IMAGE */}
      {!compact ? (
        <MenuItemImage
          name={name}
          imageUrl={imageUrl}
          className="pos-product-card__image"
        />
      ) : null}

      {/* PRODUCT DETAILS */}
      <div className="pos-product-card__content">
        <div className="pos-product-card__name-row">
          <h3
            className="pos-product-card__name"
            title={name}
          >
            {name}
          </h3>
        </div>

        {(promoBadge || scheduleNotice || unavailableReason) && (
          <div className="flex flex-wrap items-center gap-1 mt-0.5">
            {promoBadge ? (
              <span className="inline-flex max-w-full truncate rounded-full bg-[#FDF1E4] border border-[#E7C9A5] px-2 py-0.5 text-[10px] font-bold text-[#87451F]">
                {promoBadge}
              </span>
            ) : null}
            {unavailableReason ? (
              <span className="inline-flex max-w-full truncate rounded-full bg-[#FEF2F2] border border-[#FECACA] px-2 py-0.5 text-[10px] font-semibold text-[#B91C1C]">
                {unavailableReason}
              </span>
            ) : scheduleNotice ? (
              <span className="inline-flex max-w-full truncate rounded-full bg-[#FAF3E6] border border-[#E4D8C3] px-2 py-0.5 text-[10px] font-semibold text-[#7A5B40]">
                {scheduleNotice}
              </span>
            ) : null}
          </div>
        )}

        <div className="pos-product-card__price-row">
          <div className="flex items-baseline gap-1.5 min-w-0">
            <strong className="pos-product-card__price">
              {formatINR(pricePaise)}
            </strong>
            {originalPricePaise !== undefined && originalPricePaise > pricePaise && (
              <span className="text-[11px] font-mono text-[#8E7B6A] line-through">
                {formatINR(originalPricePaise)}
              </span>
            )}
          </div>

          {!compact && stockState && (
            <StatusBadge
              label={stockLabel}
              variant={stockVariant}
              className={[
                "pos-product-card__status",
                `pos-product-card__status--${stockState}`,
              ].join(" ")}
            />
          )}
        </div>

        {/* ADD / LOADING / SUCCESS BUTTON */}
        <Button
          fullWidth
          variant={inOrder ? "primary" : "outline"}
          disabled={soldOut || maxed || isLoading}
          isLoading={isLoading}
          onClick={handleAddClick}
          aria-pressed={inOrder}
          className={[
            "!mt-0 !flex !min-h-[40px] !w-full !shrink-0",
            "!items-center !justify-center",
            "!gap-2 !rounded-[10px]",
            "!px-3 !text-[14px] !font-semibold",

            // DEFAULT ADD
            !inOrder && !isLoading
              ? "!border-[#E5D5C2] !bg-white !text-[#292524]"
              : "",

            // LOADING - REFERENCE COLORS
            isLoading
              ? "!border-transparent !bg-[#F1E2CF] !text-[#765B42] !opacity-100"
              : "",

            // SUCCESS
            inOrder && !isLoading
              ? "!border-[#875A3B] !bg-[#875A3B] !text-white"
              : "",
          ].join(" ")}
        >
          {isLoading
            ? "Adding..."
            : soldOut
              ? "Unavailable"
              : maxed
                ? "Max quantity reached"
                : inOrder
                  ? `✓ In order · ${qtyLabel}`
                  : "+ Add"}
        </Button>

      </div>
    </Card>
  );
}

export default ProductCard;
