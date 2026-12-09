import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Minus, Plus, Trash2 } from "lucide-react";
import { EmptyState, ErrorRecoveryState } from "../components/CustomerStates";
import { MobileShell } from "../components/MobileShell";
import {
  createIdempotencyKey,
  createPublicOrder,
  isCustomerApiError,
} from "../lib/customerApi";
import { formatINR } from "../lib/money";
import { useOnlineStatus } from "../lib/useOnlineStatus";
import { computeCartTotals, useCartStore } from "../stores/cartStore";
import { useSessionStore } from "../stores/sessionStore";

const PHONE_PATTERN = /^[0-9+().\-\s]{5,32}$/;

export function CartPage() {
  const navigate = useNavigate();
  const isOnline = useOnlineStatus();

  const hotelCode = useSessionStore((state) => state.hotelCode) ?? "";
  const tableCode = useSessionStore((state) => state.tableCode) ?? "";
  const hotelName = useSessionStore((state) => state.hotelName);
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

  const nameId = useId();
  const phoneId = useId();
  const phoneHintId = useId();
  const phoneErrorId = useId();
  const phoneInputRef = useRef<HTMLInputElement | null>(null);

  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [phoneTouched, setPhoneTouched] = useState(false);

  // Keep idempotency key stable across retries for the same cart submission
  const cartSignature = useMemo(
    () =>
      items
        .map((item) => `${item.lineKey}:${item.quantity}`)
        .join("|"),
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

  const phoneDescribedBy = phoneError
    ? `${phoneHintId} ${phoneErrorId}`
    : phoneHintId;

  return (
    <MobileShell
      testId="customer-cart-page"
      hotelName={hotelName ?? hotelCode}
      tableLabel={tableLabel ?? tableCode}
      title="Review Cart"
      backLabel="Back to menu"
      onBack={handleBackToMenu}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <h1 className="font-[var(--urqr-font-display)] text-xl font-bold text-[var(--urqr-text)]">
          Your Table Order
        </h1>

        {items.length === 0 ? (
          <EmptyState
            testId="empty-cart-state"
            icon="cart"
            title="Your cart is empty"
            description="Add dishes from the menu to place an order for your table."
            actionLabel="Browse Menu"
            onAction={handleBackToMenu}
          />
        ) : (
          <>
            <ul className="flex flex-col gap-2.5" aria-label="Cart items">
              {items.map((item) => (
                <li
                  key={item.lineKey}
                  data-testid={`cart-item-${item.menuItemId}`}
                  className="flex flex-col gap-2 rounded-[var(--urqr-radius-xl)] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-3.5 shadow-[var(--urqr-shadow-sm)]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-[var(--urqr-radius-sm)] border px-1.5 py-0.5 text-[10px] font-bold uppercase ${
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
                        <h2 className="truncate text-sm font-bold text-[var(--urqr-text)]">
                          {item.name}
                        </h2>
                      </div>

                      {item.addons && item.addons.length > 0 ? (
                        <p className="mt-1 text-xs text-[var(--urqr-text-secondary)]">
                          Add-ons: {item.addons.join(", ")}
                        </p>
                      ) : null}
                      {item.notes ? (
                        <p className="mt-0.5 text-xs italic text-[var(--urqr-text-secondary)]">
                          Note: {item.notes}
                        </p>
                      ) : null}
                    </div>

                    <button
                      type="button"
                      aria-label={`Remove ${item.name}`}
                      onClick={() => removeItem(item.lineKey)}
                      className="urqr-focus inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--urqr-radius-md)] text-[var(--urqr-error)]"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-[var(--urqr-border)] pt-2">
                    <div
                      role="group"
                      aria-label={`${item.name} cart quantity`}
                      className="flex items-center rounded-[var(--urqr-radius-md)] border border-[var(--urqr-border-strong)] bg-[var(--urqr-surface-container)]"
                    >
                      <button
                        type="button"
                        aria-label={`Decrease ${item.name}`}
                        onClick={() => decrementItem(item.lineKey)}
                        className="urqr-focus inline-flex h-11 w-11 items-center justify-center text-[var(--urqr-text)]"
                      >
                        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <span
                        data-testid={`cart-qty-${item.menuItemId}`}
                        className="min-w-[1.75rem] text-center font-[var(--urqr-font-mono)] text-xs font-bold tabular-nums"
                      >
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        aria-label={`Increase ${item.name}`}
                        onClick={() => incrementItem(item.lineKey)}
                        className="urqr-focus inline-flex h-11 w-11 items-center justify-center text-[var(--urqr-text)]"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>

                    <p className="font-[var(--urqr-font-mono)] text-sm font-bold text-[var(--urqr-text)]">
                      {formatINR(item.unitPricePaise * item.quantity)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>

            <section
              aria-label="Bill summary"
              className="flex flex-col gap-2 rounded-[var(--urqr-radius-xl)] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-3.5 text-sm shadow-[var(--urqr-shadow-sm)]"
            >
              <h2 className="text-xs font-bold uppercase tracking-wide text-[var(--urqr-text-secondary)]">
                Bill Breakdown
              </h2>
              <div className="flex justify-between text-xs text-[var(--urqr-text-secondary)]">
                <span>Subtotal</span>
                <span data-testid="cart-subtotal" className="font-[var(--urqr-font-mono)]">
                  {formatINR(totals.subtotalPaise)}
                </span>
              </div>
              <div className="flex justify-between text-xs text-[var(--urqr-text-secondary)]">
                <span>CGST</span>
                <span data-testid="cart-cgst" className="font-[var(--urqr-font-mono)]">
                  {formatINR(totals.cgstPaise)}
                </span>
              </div>
              <div className="flex justify-between text-xs text-[var(--urqr-text-secondary)]">
                <span>SGST</span>
                <span data-testid="cart-sgst" className="font-[var(--urqr-font-mono)]">
                  {formatINR(totals.sgstPaise)}
                </span>
              </div>
              <div className="mt-1 flex justify-between border-t border-[var(--urqr-border)] pt-2 text-base font-bold text-[var(--urqr-text)]">
                <span>Total</span>
                <span data-testid="cart-total" className="font-[var(--urqr-font-mono)]">
                  {formatINR(totals.totalPaise)}
                </span>
              </div>
            </section>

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

            <form
              onSubmit={handlePlaceOrder}
              noValidate
              aria-label="Guest details and place order"
              className="flex flex-col gap-3 rounded-[var(--urqr-radius-xl)] border border-[var(--urqr-border)] bg-[var(--urqr-surface)] p-3.5 shadow-[var(--urqr-shadow-sm)]"
            >
              <h2 className="text-xs font-bold uppercase tracking-wide text-[var(--urqr-text-secondary)]">
                Guest Details (Optional)
              </h2>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor={nameId}
                  className="text-xs font-semibold text-[var(--urqr-text)]"
                >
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
                  placeholder="Optional"
                  className="urqr-input"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor={phoneId}
                  className="text-xs font-semibold text-[var(--urqr-text)]"
                >
                  Mobile Number
                </label>
                <span
                  id={phoneHintId}
                  className="text-xs text-[var(--urqr-text-secondary)]"
                >
                  Optional — 5–32 chars (digits, +, (), -, or spaces)
                </span>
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
                  aria-describedby={phoneDescribedBy}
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
                  className="urqr-input"
                />
                {phoneError ? (
                  <p
                    id={phoneErrorId}
                    role="alert"
                    className="text-xs font-medium text-[var(--urqr-error)]"
                  >
                    {phoneError}
                  </p>
                ) : null}
              </div>

              <button
                type="submit"
                disabled={placeOrderMutation.isPending || !isOnline}
                className="urqr-focus mt-1 inline-flex min-h-[48px] w-full items-center justify-center rounded-[var(--urqr-radius-md)] bg-[var(--urqr-primary)] px-4 py-3 text-sm font-bold text-[var(--urqr-on-primary)] disabled:bg-[var(--urqr-disabled-bg)] disabled:text-[var(--urqr-disabled-text)]"
              >
                {placeOrderMutation.isPending
                  ? "Sending Order to Kitchen..."
                  : !isOnline
                    ? "Reconnect to Place Order"
                    : `Place Order · ${formatINR(totals.totalPaise)}`}
              </button>
            </form>
          </>
        )}
      </div>
    </MobileShell>
  );
}
