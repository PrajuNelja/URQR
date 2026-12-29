
import { PosIcon } from "../../../../components/Icons/PosIcon";
import { Card } from "../../../../components/DataCard/Card";
import { CartItemRow } from "../../../../components/Cart/CartItemRow";

import type { CartItem } from "../../Types/billing.types";

interface BillingCartProps {
  items: CartItem[];

  updateQuantity: (
    id: string | number,
    delta: number
  ) => void;
  onItemNoteChange?: (id: string | number, note: string) => void;

  orderId?: string | number | null;

  activeDishId?: string | number | null;

  onSelectDish?: (id: string | number) => void;

  orderContextSlot?: React.ReactNode;
}

export function BillingCart({
  items,
  updateQuantity,
  onItemNoteChange,
  orderId,
  activeDishId,
  onSelectDish,
  orderContextSlot,
}: BillingCartProps) {

  const hasBackendOrderId =
    orderId !== null &&
    orderId !== undefined &&
    String(orderId).trim() !== "";

  const displayedOrderId = hasBackendOrderId
    ? String(orderId).trim().replace(/^#/, "")
    : null;

  const totalUnits = items.reduce(
    (sum, item) => sum + item.quantity,
    0
  );

  return (
    <Card
      as="section"
      padding="none"
      className="urqr-billing-cart"
    >

      {/* ORDER SUMMARY HEADER */}

      <div className="urqr-billing-cart-heading">

        <div className="urqr-billing-cart-heading-info">

          <h2>Order Summary</h2>

          <p>
            {items.length}{" "}
            {items.length === 1 ? "item" : "items"}

            {" · "}

            {totalUnits}{" "}
            {totalUnits === 1 ? "unit" : "units"}
          </p>

          {items.length > 0 && (
            <p className="sr-only">
              Qty: 0-9 or Q · +/- · Del
            </p>
          )}

        </div>

        {displayedOrderId && (
          <span
            className="urqr-billing-order-id"
            title="Order ID from backend"
          >
            Order #{displayedOrderId}
          </span>
        )}

      </div>

      {orderContextSlot}

      {/* CART ITEMS */}

      <div className="urqr-billing-cart-items">

        {items.length === 0 ? (

          /* EMPTY CART STATE */

          <div
            className="
              flex flex-col
              items-center justify-center
              py-16 px-4
              text-center my-auto
              min-h-[260px]
            "
          >

            {/* SVG CART ICON WITHOUT BACKGROUND */}

            <div
              className="
                flex items-center justify-center
                mb-4
              "
              style={{
                background: "transparent",
                border: "none",
                borderRadius: 0,
                boxShadow: "none",
              }}
            >
              <PosIcon
                name="cart"
                size={36}
                strokeWidth={1.8}
                className="text-primary"
                aria-hidden="true"
                style={{
                  background: "transparent",
                  border: "none",
                  borderRadius: 0,
                  boxShadow: "none",
                }}
              />
            </div>

            <p className="text-base font-bold text-text">
              Your cart is empty
            </p>

            <p
              className="
                mt-1.5 text-xs
                text-text-secondary
                max-w-[240px]
                leading-relaxed
              "
            >
              Select dishes from the menu catalog
              to begin adding items to this order.
            </p>

          </div>

        ) : (

          /* REUSABLE CART ITEM ROWS */

          items.map(({ dish, quantity, notes, selectedAddons, comboSelections }) => {
            const fullUnitAddonDelta = (selectedAddons ?? []).reduce(
              (sum, addon) =>
                addon.count === undefined || addon.count >= quantity
                  ? sum + addon.priceDelta
                  : sum,
              0,
            );
            const comboUpgradePaise = dish.promo?.isCombo
              ? (dish.promo.comboChoiceGroups ?? []).reduce((sum, grp) => {
                  const picked = comboSelections?.[grp.id];
                  const opt =
                    grp.options.find((o) => o.menuItemId === picked) ??
                    grp.options.find((o) => o.available) ??
                    grp.options[0];
                  return sum + Math.max(0, opt?.priceDeltaPaise ?? 0);
                }, 0)
              : 0;
            const effectiveBasePaise = dish.promo?.promoApplied
              ? dish.promo.effectiveUnitPricePaise
              : Math.round(dish.price * 100);
            return (
              <CartItemRow
                key={dish.id}

                productName={dish.name}

                unitPricePaise={
                  effectiveBasePaise +
                  comboUpgradePaise +
                  Math.round(fullUnitAddonDelta * 100)
                }

                quantity={quantity}
                note={notes}
                selectedAddons={selectedAddons}
                onNoteChange={onItemNoteChange ? (note) => onItemNoteChange(dish.id, note) : undefined}

                maxQuantity={
                  Math.min(15, dish.stock ?? 15)
                }

                isActive={
                  activeDishId !== null &&
                  activeDishId !== undefined &&
                  String(activeDishId) === String(dish.id)
                }

                onSelect={() => {
                  onSelectDish?.(dish.id);
                }}

                onQuantityChange={(newQuantity) => {
                  updateQuantity(
                    dish.id,
                    newQuantity - quantity
                  );
                }}

                onRemove={() => {
                  updateQuantity(
                    dish.id,
                    -quantity
                  );
                }}
              />
            );
          })

        )}

      </div>

    </Card>
  );
}

export default BillingCart;
