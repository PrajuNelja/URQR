import { formatInr, type OrderView } from "../../Table_Management/Types/Orders";
import { orderBalanceDue } from "../Hooks/waiterTabletOrderHelpers";

export function SeparateOrderPayment({ orders, onSelect }: {
  orders: OrderView[];
  onSelect: (orderId: string) => void;
}) {
  if (orders.length < 2) return null;
  return (
    <details className="mx-3 shrink-0 rounded-xl border border-[#E6DEC8] p-3 text-xs dark:border-[#43352A]">
      <summary className="cursor-pointer font-bold">Pay separately by order</summary>
      <p className="my-2">Choose one order to settle. The chairs stay together.</p>
      {orders.map(order => (
        <button
          key={order.id}
          type="button"
          data-testid={`pay-order-${order.id}`}
          onClick={() => onSelect(order.id)}
          className="flex w-full items-center justify-between gap-2 border-t border-[#E6DEC8] py-3 text-left font-semibold dark:border-[#43352A]"
        >
          <span>{order.chairCode} #{order.orderNumber}</span>
          <span>{formatInr(orderBalanceDue(order))}</span>
        </button>
      ))}
    </details>
  );
}
