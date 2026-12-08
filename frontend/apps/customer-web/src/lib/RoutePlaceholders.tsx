import { Link } from "@tanstack/react-router";
import { useCartStore } from "../stores/cartStore";
import { useSessionStore } from "../stores/sessionStore";

export function MenuPlaceholderView({
  hotelCode,
  tableCode,
}: {
  hotelCode: string;
  tableCode: string;
}) {
  const itemCount = useCartStore((state) =>
    state.items.reduce((sum, item) => sum + item.quantity, 0),
  );

  return (
    <main
      data-testid="customer-menu-route"
      className="mx-auto flex min-h-dvh w-full max-w-[360px] flex-col gap-3 p-4"
    >
      <header className="flex items-center justify-between border-b pb-2">
        <div>
          <p className="text-xs uppercase tracking-wide">Table Ordering</p>
          <h1 className="text-lg font-semibold">
            {hotelCode} · {tableCode}
          </h1>
        </div>
        <Link to="/cart" className="rounded border px-3 py-1.5 text-sm">
          Cart ({itemCount})
        </Link>
      </header>
      <p className="text-sm">
        Menu shell ready for Track B2 mobile UI components.
      </p>
    </main>
  );
}

export function CartPlaceholderView() {
  const hotelCode = useSessionStore((state) => state.hotelCode);
  const tableCode = useSessionStore((state) => state.tableCode);
  const items = useCartStore((state) => state.items);

  return (
    <main
      data-testid="customer-cart-route"
      className="mx-auto flex min-h-dvh w-full max-w-[360px] flex-col gap-3 p-4"
    >
      <header className="flex items-center justify-between border-b pb-2">
        <h1 className="text-lg font-semibold">Your Cart</h1>
        {hotelCode && tableCode ? (
          <Link
            to="/h/$hotelCode/t/$tableCode"
            params={{ hotelCode, tableCode }}
            className="text-sm underline"
          >
            Back to Menu
          </Link>
        ) : null}
      </header>
      <p className="text-sm">
        {items.length === 0
          ? "Your cart is currently empty."
          : `${items.length} line item(s) in cart.`}
      </p>
    </main>
  );
}

export function OrderTrackingPlaceholderView({
  orderId,
  token,
}: {
  orderId: string;
  token?: string;
}) {
  const storedToken = useSessionStore((state) =>
    state.getTrackingTokenForOrder(orderId),
  );
  const activeToken = token ?? storedToken;

  return (
    <main
      data-testid="customer-order-route"
      className="mx-auto flex min-h-dvh w-full max-w-[360px] flex-col gap-3 p-4"
    >
      <h1 className="text-lg font-semibold">Order {orderId}</h1>
      <p className="text-sm">
        {activeToken
          ? "Tracking session active."
          : "Missing order tracking token."}
      </p>
    </main>
  );
}

export function InvalidQrPlaceholderView() {
  return (
    <main
      data-testid="customer-invalid-qr-route"
      className="mx-auto flex min-h-dvh w-full max-w-[360px] flex-col items-center justify-center gap-2 p-6 text-center"
    >
      <h1 className="text-lg font-semibold">Invalid or Expired Table QR</h1>
      <p className="text-sm">
        Please scan the QR code placed on your dining table to open the menu.
      </p>
    </main>
  );
}
