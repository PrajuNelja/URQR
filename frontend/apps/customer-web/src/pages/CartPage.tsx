import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ShoppingBag,
  UtensilsCrossed,
} from "lucide-react";
import { OfflineBufferedIcon } from "../components/icons/UrqrCustomerIcons";
import { ErrorRecoveryState } from "../components/CustomerStates";
import { StitchCartHeader } from "../components/stitch/StitchCartHeader";
import { StitchCartItemCard } from "../components/stitch/StitchCartItemCard";
import { StitchCartSummaryCard } from "../components/stitch/StitchCartSummaryCard";
import {
  createIdempotencyKey,
  createPublicOrder,
  fetchPublicMenu,
  isCustomerApiError,
} from "../lib/customerApi";
import { formatINR } from "../lib/money";
import { customerQueryKeys } from "../lib/queryClient";
import { useActiveTableOrders } from "../lib/useActiveTableOrders";
import { useOnlineStatus } from "../lib/useOnlineStatus";
import {
  computeCartLineBreakdown,
  computeCartTotals,
  useCartStore,
} from "../stores/cartStore";
import {
  CHAIR_ROUTE_SENTINEL,
  formatCustomerSeatLabel,
  useSessionStore,
} from "../stores/sessionStore";

export function CartPage() {
  const navigate = useNavigate();
  const isOnline = useOnlineStatus();

  const hotelCode = useSessionStore((state) => state.hotelCode) ?? "";
  const tableCode = useSessionStore((state) => state.tableCode) ?? "";
  const tableLabel = useSessionStore((state) => state.tableLabel);
  const qrToken = useSessionStore((state) => state.qrToken);
  const sessionCustomerName = useSessionStore((state) => state.customerName);
  const setActiveOrder = useSessionStore((state) => state.setActiveOrder);

  const items = useCartStore((state) => state.items);
  const appliedCoupon = useCartStore((state) => state.appliedCoupon);
  const customerName = useCartStore((state) => state.customerName);
  const incrementItem = useCartStore((state) => state.incrementItem);
  const decrementItem = useCartStore((state) => state.decrementItem);
  const removeItem = useCartStore((state) => state.removeItem);
  const setCustomerDetails = useCartStore((state) => state.setCustomerDetails);
  const syncMenuItemPrices = useCartStore((state) => state.syncMenuItemPrices);
  const acceptMenuItemPrices = useCartStore(
    (state) => state.acceptMenuItemPrices,
  );
  const setAppliedCoupon = useCartStore((state) => state.setAppliedCoupon);
  const toOrderPayload = useCartStore((state) => state.toOrderPayload);
  const clearCart = useCartStore((state) => state.clearCart);
  const [priceUpdatedNotice, setPriceUpdatedNotice] = useState(false);

  const { data: menu, refetch: refetchMenu } = useQuery({
    queryKey: customerQueryKeys.menu(hotelCode, tableCode, qrToken),
    queryFn: ({ signal }) =>
      fetchPublicMenu(hotelCode, tableCode, {
        signal,
        qrToken: qrToken ?? undefined,
      }),
    enabled: Boolean(hotelCode && tableCode && isOnline),
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    refetchInterval: 10_000,
  });

  useEffect(() => {
    if (menu) {
      const adjusted = syncMenuItemPrices(menu.items);
      if (adjusted) setPriceUpdatedNotice(true);
    }
  }, [menu, syncMenuItemPrices]);

  useEffect(() => {
    if (sessionCustomerName === null) {
      return;
    }
    const cleanSessionName = sessionCustomerName.trim();
    if (customerName !== cleanSessionName) {
      setCustomerDetails({ customerName: cleanSessionName });
    }
  }, [customerName, sessionCustomerName, setCustomerDetails]);

  const totals = useMemo(
    () => computeCartTotals(items, appliedCoupon),
    [items, appliedCoupon],
  );

  const handleApplyCoupon = (rawCode: string): string | null => {
    const code = rawCode.trim().toUpperCase();
    if (!code) return "Enter a promo code first.";
    const available = menu?.coupons ?? [];
    const matched = available.find((c) => c.code.toUpperCase() === code);
    if (!matched) {
      return `Coupon "${code}" is invalid or inactive.`;
    }
    const preCouponTotals = computeCartTotals(items, null);
    if (preCouponTotals.subtotalPaise < matched.minSpendPaise) {
      return `Minimum post-offer bill of ${formatINR(matched.minSpendPaise)} required for ${matched.code}.`;
    }
    const eligibleBase = items.reduce(
      (sum, entry) => sum + computeCartLineBreakdown(entry).couponEligibleBasePaise,
      0,
    );
    if (eligibleBase <= 0) {
      return `Coupon ${matched.code} cannot stack with Combo or Happy Hour items.`;
    }
    setAppliedCoupon(matched);
    return null;
  };
  const estimatedWaitLabel = useMemo(() => {
    if (!menu || menu.liveEtaEnabled === false || items.length === 0) return null;
    const byId = new Map(menu.items.map((entry) => [entry.id, entry]));
    let maxMin = 0;
    let maxMax = 0;
    for (const cartItem of items) {
      const menuItem = byId.get(cartItem.menuItemId);
      if (!menuItem || menuItem.etaMinMinutes == null || menuItem.etaMaxMinutes == null) {
        continue;
      }
      const qtyExtra =
        cartItem.quantity > 1
          ? Math.max(
              0,
              Math.round(
                (menuItem.prepTimeMinutes ?? menuItem.etaMinMinutes) *
                  (Math.min(2, 1 + 0.22 * Math.sqrt(cartItem.quantity - 1)) - 1),
              ),
            )
          : 0;
      const itemMin = menuItem.etaMinMinutes + qtyExtra;
      const itemMax = menuItem.etaMaxMinutes + qtyExtra;
      if (itemMax > maxMax) {
        maxMin = itemMin;
        maxMax = itemMax;
      }
    }
    return maxMax > 0 ? `~${maxMin}–${maxMax} min` : null;
  }, [items, menu]);
  const { activeOrders: activeTableOrders } = useActiveTableOrders(
    hotelCode,
    tableCode,
    undefined,
    { redirectOnSettlement: true },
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
    retry: (failureCount, err) =>
      isCustomerApiError(err) && err.status === 429 && failureCount < 2,
    retryDelay: (attemptIndex) => Math.min(2_500, 1_000 * (attemptIndex + 1)),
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
    if (hotelCode === CHAIR_ROUTE_SENTINEL && tableCode) {
      void navigate({
        to: "/c/$chairCode",
        params: { chairCode: tableCode },
        ...(qrToken ? { search: { t: qrToken } } : {}),
      });
    } else if (hotelCode && tableCode) {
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

  const displayTable = formatCustomerSeatLabel({
    hotelCode,
    tableCode,
    tableLabel,
  });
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
          onBack={handleBackToMenu}
        />

        {!isOnline ? (
          <div
            role="status"
            data-testid="offline-banner"
            className="flex shrink-0 items-center gap-2 border-b border-[var(--urqr-warning-border)] bg-[var(--urqr-warning-bg)] px-4 py-2 text-xs font-medium text-[var(--urqr-warning)]"
          >
            <OfflineBufferedIcon size={16} className="shrink-0" />
            <span>
              You are offline. Reconnect to submit your chair order.
            </span>
          </div>
        ) : null}

        {items.length === 0 ? (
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
              {/* Live Offer Refresh Notice (Scenario 3.24) */}
              {priceUpdatedNotice ? (
                <div
                  role="status"
                  className="flex items-center justify-between gap-2 rounded-[12px] border border-[#E7D4BA] bg-[#FDF5E8] px-3 py-2 text-[11.5px] font-semibold text-[#87451F]"
                >
                  <span>Menu offers updated — cart prices reflect latest offer rates.</span>
                  <button
                    type="button"
                    onClick={() => setPriceUpdatedNotice(false)}
                    className="shrink-0 cursor-pointer underline"
                  >
                    Dismiss
                  </button>
                </div>
              ) : null}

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
                grossSubtotalPaise={totals.grossSubtotalPaise}
                promoDiscountPaise={totals.promoDiscountPaise}
                couponDiscountPaise={totals.couponDiscountPaise}
                appliedCoupon={appliedCoupon}
                availableCoupons={menu?.coupons ?? []}
                couponEnabled={menu?.combosHappyHourEnabled ?? false}
                onApplyCoupon={handleApplyCoupon}
                onRemoveCoupon={() => setAppliedCoupon(null)}
                cgstPaise={totals.cgstPaise}
                sgstPaise={totals.sgstPaise}
                taxPaise={totals.taxPaise}
                totalPaise={totals.totalPaise}
                previousOrdersTotalPaise={previousOrdersTotalPaise}
                previousOrderCount={activeTableOrders.length}
                estimatedWaitLabel={estimatedWaitLabel}
              />

              {placeOrderMutation.isError ? (
                isCustomerApiError(placeOrderMutation.error) &&
                placeOrderMutation.error.serverCode === "PRICE_CHANGED" ? (
                  <section
                    data-testid="price-changed-dialog"
                    className="flex flex-col gap-2.5 rounded-[16px] border border-[#E7C29E] bg-[#FFF8EB] p-3.5"
                  >
                    <div className="flex items-start gap-2 text-[#87451F]">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <h3 className="text-[13px] font-bold">
                          Offer Price Updated
                        </h3>
                        <p className="mt-0.5 text-[12px] text-[#5C4430]">
                          {placeOrderMutation.error.message}
                        </p>
                      </div>
                    </div>
                    {(placeOrderMutation.error.priceChanges ?? []).length > 0 ? (
                      <ul className="flex flex-col gap-1 rounded-[10px] border border-[#EED9BF] bg-white px-2.5 py-2 text-[11.5px]">
                        {(placeOrderMutation.error.priceChanges ?? []).map((chg) => (
                          <li
                            key={chg.menuItemId}
                            className="flex items-center justify-between gap-2"
                          >
                            <span className="truncate font-semibold text-[#30251D]">
                              {chg.name}
                            </span>
                            <span className="shrink-0 font-[var(--urqr-font-mono)] text-[#87451F]">
                              <span className="mr-1.5 text-[#9A8C80] line-through">
                                {formatINR(chg.expectedUnitPricePaise)}
                              </span>
                              {formatINR(chg.currentUnitPricePaise)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => {
                        void refetchMenu().then((res) => {
                          if (res.data) {
                            acceptMenuItemPrices(res.data.items);
                          }
                          idempotencyStateRef.current = null;
                          triggerPlaceOrder();
                        });
                      }}
                      className="urqr-focus w-full cursor-pointer rounded-full bg-[#87451F] px-4 py-2 text-[12.5px] font-bold text-white hover:bg-[#6E3616]"
                    >
                      Accept Updated Price &amp; Retry
                    </button>
                  </section>
                ) : (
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
                )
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
