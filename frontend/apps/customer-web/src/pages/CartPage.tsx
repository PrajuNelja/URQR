import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
  CheckCircle2,
  PlusCircle,
  ShoppingBag,
  UserRound,
  UtensilsCrossed,
  WifiOff,
} from "lucide-react";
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

const PHONE_PATTERN = /^[0-9+().\-\s]{5,32}$/;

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
  const customerPhone = useCartStore((state) => state.customerPhone);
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

  const nameId = useId();
  const phoneId = useId();
  const phoneErrorId = useId();
  const phoneInputRef = useRef<HTMLInputElement | null>(null);

  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [phoneTouched, setPhoneTouched] = useState(false);

  const cartSignature = useMemo(
    () => items.map((item) => `${item.lineKey}:${item.quantity}`).join("|"),
    [items],
  );
  const idempotencyStateRef = useRef<{ signature: string; key: string } | null>(
    null,
  );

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
  });

  const validatePhoneValue = (rawValue: string): string | null => {
    const trimmed = rawValue.trim();
    if (!trimmed) return null;
    if (!PHONE_PATTERN.test(trimmed)) {
      return "Enter 5 to 32 characters (digits, +, -, (), or spaces only).";
    }
    return null;
  };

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

  const handlePlaceOrder = (event: React.FormEvent) => {
    event.preventDefault();
    if (items.length === 0 || !isOnline) return;

    const validationError = validatePhoneValue(customerPhone);
    setPhoneTouched(true);
    setPhoneError(validationError);
    if (validationError) {
      phoneInputRef.current?.focus();
      return;
    }

    placeOrderMutation.mutate();
  };

  const displayTable = tableLabel ?? (tableCode ? `Table ${tableCode}` : "Table");
  const itemCountLabel =
    totals.itemCount === 1 ? "1 item" : `${totals.itemCount} items`;

  return (
    <div className="min-h-dvh w-full bg-[var(--urqr-bg)] text-[var(--urqr-text)] antialiased">
      <div
        data-testid="customer-cart-page"
        className="relative mx-auto flex min-h-dvh w-full max-w-[var(--urqr-shell-max-width)] flex-col overflow-x-hidden bg-[var(--urqr-bg)]"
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
            className="flex items-center gap-2 border-b border-[var(--urqr-warning-border)] bg-[var(--urqr-warning-bg)] px-4 py-2 text-xs font-medium text-[var(--urqr-warning)]"
          >
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              You are offline. Reconnect to submit your table order.
            </span>
          </div>
        ) : null}

        {items.length === 0 ? (
          <main
            id="main-content"
            tabIndex={-1}
            className="flex flex-1 flex-col gap-3 px-4 py-5"
          >
            {activeTableOrders.length > 0 ? (
              <>
                <StitchActiveOrdersCard entries={activeTableOrders} showActions />
                <section
                  data-testid="empty-cart-state"
                  className="flex flex-col items-center justify-center gap-2 rounded-[16px] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-5 text-center"
                >
                  <p className="text-[12px] text-[var(--urqr-text-muted)]">
                    Want to add more dishes alongside your active table order?
                  </p>
                  <button
                    type="button"
                    onClick={handleBackToMenu}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-4 py-2 text-[13px] font-semibold text-[var(--urqr-text)] transition-colors hover:bg-[var(--urqr-surface-container)]"
                  >
                    <PlusCircle className="h-4 w-4 text-[var(--urqr-primary)]" aria-hidden="true" />
                    <span>Add More Items</span>
                  </button>
                </section>
              </>
            ) : (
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
            )}
          </main>
        ) : (
          <form
            onSubmit={handlePlaceOrder}
            noValidate
            aria-label="Guest details and place order"
            className="flex flex-1 flex-col"
          >
            <main
              id="main-content"
              tabIndex={-1}
              className="flex min-w-0 flex-1 flex-col gap-3 px-4 pb-6 pt-3"
            >
              {activeTableOrders.length > 0 ? (
                <StitchActiveOrdersCard entries={activeTableOrders} showActions />
              ) : null}

              {/* Table & "Add More Items" Strip */}
              <div className="flex items-center justify-between rounded-[12px] border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-3 py-2">
                <span className="text-[12px] font-semibold text-[var(--urqr-text)]">
                  {activeTableOrders.length > 0 ? "New Items to Add" : "Order Items"}
                </span>
                {hotelCode && tableCode ? (
                  <Link
                    to="/h/$hotelCode/t/$tableCode"
                    params={{ hotelCode, tableCode }}
                    className="inline-flex items-center gap-1 rounded-full bg-[var(--urqr-success-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--urqr-on-success-container)] transition-colors hover:bg-[var(--urqr-success-border)]/40"
                  >
                    <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Add More Items</span>
                  </Link>
                ) : null}
              </div>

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

              {/* Compact Guest Details Card matching Stitch card radius */}
              <section className="flex flex-col gap-2 rounded-[16px] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-3">
                <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--urqr-text)]">
                  <UserRound
                    className="h-4 w-4 text-[var(--urqr-primary)]"
                    aria-hidden="true"
                  />
                  <span>Guest Details (Optional)</span>
                </div>

                <div className="grid grid-cols-1 gap-2">
                  <div>
                    <label htmlFor={nameId} className="urqr-visually-hidden">
                      Your Name
                    </label>
                    <input
                      id={nameId}
                      name="customerName"
                      type="text"
                      autoComplete="name"
                      maxLength={100}
                      value={customerName}
                      onChange={(event) =>
                        setCustomerDetails({ customerName: event.target.value })
                      }
                      placeholder="Your name (optional)"
                      className="w-full rounded-[12px] border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-3 py-2 text-[12px] text-[var(--urqr-text)] placeholder:text-[var(--urqr-text-muted)] focus:border-[var(--urqr-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--urqr-primary)]"
                    />
                  </div>

                  <div>
                    <label htmlFor={phoneId} className="urqr-visually-hidden">
                      Mobile Number
                    </label>
                    <input
                      ref={phoneInputRef}
                      id={phoneId}
                      name="customerPhone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      enterKeyHint="done"
                      value={customerPhone}
                      aria-invalid={phoneError ? "true" : "false"}
                      aria-describedby={phoneError ? phoneErrorId : undefined}
                      onChange={(event) => {
                        const nextVal = event.target.value;
                        setCustomerDetails({ customerPhone: nextVal });
                        if (phoneError) {
                          setPhoneError(validatePhoneValue(nextVal));
                        }
                      }}
                      onBlur={() => {
                        if (customerPhone.trim().length > 0 || phoneTouched) {
                          setPhoneTouched(true);
                          setPhoneError(validatePhoneValue(customerPhone));
                        }
                      }}
                      placeholder="Mobile number (optional)"
                      className="w-full rounded-[12px] border border-[var(--urqr-border)] bg-[var(--urqr-surface-alt)] px-3 py-2 text-[12px] text-[var(--urqr-text)] placeholder:text-[var(--urqr-text-muted)] focus:border-[var(--urqr-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--urqr-primary)]"
                    />
                    {phoneError ? (
                      <p
                        id={phoneErrorId}
                        role="alert"
                        className="mt-1 text-[11px] font-medium text-[var(--urqr-error)]"
                      >
                        {phoneError}
                      </p>
                    ) : null}
                  </div>
                </div>
              </section>

              {/* Dedicated Stitch Bill Summary Card */}
              <StitchCartSummaryCard
                subtotalPaise={totals.subtotalPaise}
                cgstPaise={totals.cgstPaise}
                sgstPaise={totals.sgstPaise}
                taxPaise={totals.taxPaise}
                totalPaise={totals.totalPaise}
              />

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
                  onRetry={() => placeOrderMutation.mutate()}
                />
              ) : null}
            </main>

            {/* Sticky Place Order Footer */}
            <footer className="sticky bottom-0 z-20 flex shrink-0 items-center gap-2.5 border-t border-[var(--urqr-border)] bg-[var(--urqr-surface)]/95 px-4 py-3 backdrop-blur-sm">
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
