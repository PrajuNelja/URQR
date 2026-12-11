import { useEffect, useMemo, useRef } from "react";
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
  CheckCircle2,
  ShoppingBag,
  UtensilsCrossed,
} from "lucide-react";
import { OfflineBufferedIcon } from "../components/icons/UrqrCustomerIcons";
import { ErrorRecoveryState } from "../components/CustomerStates";
import { StitchActiveOrdersCard } from "../components/stitch/StitchActiveOrdersCard";
import { StitchCartHeader } from "../components/stitch/StitchCartHeader";
import { StitchCartItemCard } from "../components/stitch/StitchCartItemCard";
import { StitchCartSummaryCard } from "../components/stitch/StitchCartSummaryCard";
import {
  createIdempotencyKey,
  createPublicOrder,
  isCustomerApiError,
} from "../lib/customerApi";
import { useActiveTableOrders } from "../lib/useActiveTableOrders";
import { useOnlineStatus } from "../lib/useOnlineStatus";
import { computeCartTotals, useCartStore } from "../stores/cartStore";
import { useSessionStore } from "../stores/sessionStore";

export function CartPage() {
  const navigate = useNavigate();
  const isOnline = useOnlineStatus();

  const hotelCode = useSessionStore((state) => state.hotelCode) ?? "";
  const tableCode = useSessionStore((state) => state.tableCode) ?? "";
  const tableLabel = useSessionStore((state) => state.tableLabel);
  const sessionCustomerName = useSessionStore((state) => state.customerName);
  const setActiveOrder = useSessionStore((state) => state.setActiveOrder);

  const items = useCartStore((state) => state.items);
  const customerName = useCartStore((state) => state.customerName);
  const incrementItem = useCartStore((state) => state.incrementItem);
  const decrementItem = useCartStore((state) => state.decrementItem);
  const removeItem = useCartStore((state) => state.removeItem);
  const setCustomerDetails = useCartStore((state) => state.setCustomerDetails);
  const toOrderPayload = useCartStore((state) => state.toOrderPayload);
  const clearCart = useCartStore((state) => state.clearCart);

  useEffect(() => {
    if (!customerName && sessionCustomerName) {
      setCustomerDetails({ customerName: sessionCustomerName });
    }
  }, [customerName, sessionCustomerName, setCustomerDetails]);

  const totals = useMemo(() => computeCartTotals(items), [items]);
  const { activeOrders: activeTableOrders } = useActiveTableOrders(
    hotelCode,
    tableCode,
  );
  const previousOrdersTotalPaise = useMemo(
    () =>
      activeTableOrders.reduce((sum, entry) => sum + entry.order.totalPaise, 0),
    [activeTableOrders],
  );

  const cartSignature = useMemo(
    () => items.map((item) => `${item.lineKey}:${item.quantity}`).join("|"),
    [items],
  );
  const idempotencyStateRef = useRef<{ signature: string; key: string } | null>(
    null,
  );
  const isSubmittingRef = useRef(false);

  const placeOrderMutation = useMutation({
    mutationFn: async () => {
      if (
        !idempotencyStateRef.current ||
        idempotencyStateRef.current.signature !== cartSignature
      ) {
        idempotencyStateRef.current = {
          signature: cartSignature,
          key: createIdempotencyKey(),
        };
      }
      const payload = toOrderPayload();
      return createPublicOrder(
        hotelCode,
        tableCode,
        payload,
        idempotencyStateRef.current.key,
      );
    },
    onSuccess: (created) => {
      setActiveOrder({
        orderId: created.orderId,
        orderNumber: created.orderNumber,
        trackingToken: created.trackingToken,
        hotelCode,
        tableCode,
        createdAt: created.createdAt,
      });
      clearCart();
      idempotencyStateRef.current = null;
      void navigate({
        to: "/order/$orderId",
        params: { orderId: created.orderId },
        search: { token: created.trackingToken },
      });
    },
    onSettled: () => {
      isSubmittingRef.current = false;
    },
  });

  const handleBackToMenu = () => {
    if (hotelCode && tableCode) {
      void navigate({
        to: "/h/$hotelCode/t/$tableCode",
        params: { hotelCode, tableCode },
      });
    } else {
      void navigate({ to: "/invalid-qr" });
    }
  };

  const triggerPlaceOrder = () => {
    if (
      items.length === 0 ||
      !isOnline ||
      isSubmittingRef.current ||
      placeOrderMutation.isPending
    ) {
      return;
    }
    isSubmittingRef.current = true;
    placeOrderMutation.mutate();
  };

  const handlePlaceOrder = (event: React.FormEvent) => {
    event.preventDefault();
    triggerPlaceOrder();
  };

  const displayTable = tableLabel ?? (tableCode ? `Table ${tableCode}` : "Table");
  const itemCountLabel =
    totals.itemCount === 1 ? "1 item" : `${totals.itemCount} items`;

  return (
    <div className="h-dvh w-full overflow-hidden bg-[var(--urqr-bg)] text-[var(--urqr-text)] antialiased">
      <div
        data-testid="customer-cart-page"
        className="relative mx-auto flex h-dvh w-full max-w-[var(--urqr-shell-max-width)] flex-col overflow-hidden overflow-x-hidden bg-[var(--urqr-bg)]"
      >
        <a
          href="#main-content"
          className="urqr-visually-hidden rounded bg-[var(--urqr-primary)] px-3 py-2 text-sm font-medium text-[var(--urqr-on-primary)]"
        >
          Skip to content
        </a>

        {/* Dedicated Stitch Cart Header */}
        <StitchCartHeader
          subtitle={`${displayTable} · ${itemCountLabel}`}
          showClear={items.length > 0}
          onBack={handleBackToMenu}
          onClear={clearCart}
        />

        {!isOnline ? (
          <div
            role="status"
            data-testid="offline-banner"
            className="flex shrink-0 items-center gap-2 border-b border-[var(--urqr-warning-border)] bg-[var(--urqr-warning-bg)] px-4 py-2 text-xs font-medium text-[var(--urqr-warning)]"
          >
            <OfflineBufferedIcon size={16} className="shrink-0" />
            <span>
              You are offline. Reconnect to submit your table order.
            </span>
          </div>
        ) : null}

        {items.length === 0 ? (
          activeTableOrders.length > 0 ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <main
                id="main-content"
                tabIndex={-1}
                className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-y-contain px-3.5 py-4"
              >
                <StitchActiveOrdersCard entries={activeTableOrders} showActions />
              </main>
              <footer className="z-20 flex shrink-0 items-center border-t border-[var(--urqr-border)] bg-[var(--urqr-surface)]/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-sm">
                <button
                  type="button"
                  onClick={handleBackToMenu}
                  className="urqr-focus flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-4 py-3 text-[14px] font-semibold text-[var(--urqr-text)] transition-colors hover:bg-[var(--urqr-surface-container)]"
                >
                  <UtensilsCrossed className="h-4 w-4 text-[var(--urqr-primary)]" aria-hidden="true" />
                  <span>Browse Menu</span>
                </button>
              </footer>
            </div>
          ) : (
            <main
              id="main-content"
              tabIndex={-1}
              className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto overscroll-y-contain px-3.5 py-4"
            >
              <section
                data-testid="empty-cart-state"
                className="my-4 flex flex-col items-center justify-center gap-2.5 rounded-[16px] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-6 text-center"
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] text-[var(--urqr-primary)]">
                  <ShoppingBag className="h-6 w-6" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="font-[var(--urqr-font-display)] text-[15px] font-bold text-[var(--urqr-text)]">
                    Your order is empty
                  </h2>
                  <p className="mt-1 text-[12px] text-[var(--urqr-text-muted)]">
                    Add dishes from the menu to start your order.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleBackToMenu}
                  className="mt-1 inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--urqr-primary)] px-4 py-2.5 text-[13px] font-semibold text-[var(--urqr-on-primary)] transition-colors hover:bg-[var(--urqr-primary-active)]"
                >
                  <UtensilsCrossed className="h-4 w-4" aria-hidden="true" />
                  <span>Browse Menu</span>
                </button>
              </section>
            </main>
          )
        ) : (
          <form
            onSubmit={handlePlaceOrder}
            noValidate
            aria-label="Place order"
            className="flex min-h-0 flex-1 flex-col"
          >
            <main
              id="main-content"
              tabIndex={-1}
              className="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5 overflow-y-auto overscroll-y-contain px-3.5 pb-5 pt-3"
            >
              {/* Cart Items Section */}
              <ul className="flex flex-col gap-2.5" aria-label="Cart items">
                {items.map((item) => (
                  <StitchCartItemCard
                    key={item.lineKey}
                    item={item}
                    onIncrement={incrementItem}
                    onDecrement={decrementItem}
                    onRemove={removeItem}
                  />
                ))}
              </ul>

              {/* Dedicated Stitch Bill Summary Card */}
              <StitchCartSummaryCard
                subtotalPaise={totals.subtotalPaise}
                cgstPaise={totals.cgstPaise}
                sgstPaise={totals.sgstPaise}
                taxPaise={totals.taxPaise}
                totalPaise={totals.totalPaise}
                previousOrdersTotalPaise={previousOrdersTotalPaise}
                previousOrderCount={activeTableOrders.length}
              />

              {/* Read-only active kitchen summary kept cleanly below new order summary */}
              {activeTableOrders.length > 0 ? (
                <StitchActiveOrdersCard
                  entries={activeTableOrders}
                  showActions={false}
                />
              ) : null}

              {placeOrderMutation.isError ? (
                <ErrorRecoveryState
                  testId="place-order-error"
                  title="Order could not be placed"
                  message={
                    isCustomerApiError(placeOrderMutation.error)
                      ? placeOrderMutation.error.message
                      : "Something went wrong while submitting your order."
                  }
                  isOffline={!isOnline}
                  onRetry={triggerPlaceOrder}
                />
              ) : null}
            </main>

            {/* Sticky Place Order Footer */}
            <footer className="z-20 flex shrink-0 items-center gap-2.5 border-t border-[var(--urqr-border)] bg-[var(--urqr-surface)]/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-sm">
              <button
                type="submit"
                disabled={placeOrderMutation.isPending || !isOnline}
                className="urqr-focus flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-full bg-[var(--urqr-primary)] px-4 py-3 text-[14px] font-semibold text-[var(--urqr-on-primary)] shadow-sm transition-colors hover:bg-[var(--urqr-primary-active)] disabled:cursor-not-allowed disabled:bg-[var(--urqr-disabled-bg)] disabled:text-[var(--urqr-disabled-text)]"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {placeOrderMutation.isPending
                    ? "Sending Order to Kitchen..."
                    : !isOnline
                      ? "Reconnect to Place Order"
                      : "Place Order"}
                </span>
                {!placeOrderMutation.isPending && isOnline ? (
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : null}
              </button>
            </footer>
          </form>
        )}
      </div>
    </div>
  );
}
