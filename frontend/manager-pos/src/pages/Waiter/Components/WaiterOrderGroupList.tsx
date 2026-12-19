import type { WaiterKitchenTicket } from "../Types/waiterTablet.types";

export interface WaiterOrderGroupItem {
  orderId: string;
  orderNumber: string;
  tickets: WaiterKitchenTicket[];
}

export interface WaiterOrderGroupListProps {
  groupedKitchenOrders: WaiterOrderGroupItem[];
  isBusy: boolean;
  allUnservedItemsReady: boolean;
  servingVariable: { ticketId: string; itemId: string } | undefined;
  isServingItem: boolean;
  onServeItem: (ticketId: string, itemId: string) => void;
  variant: "tablet" | "mobile";
}

function kitchenItemBadgeClass(status: WaiterKitchenTicket["kitchenStatus"]): string {
  switch (status) {
    case "READY":
      return "bg-[#EEF7F0] text-[#2A7B46] border-[#CBE3D1]";
    case "PREPARING":
      return "bg-[#FEF6E7] text-[#B56E18] border-[#F3D9A4]";
    case "SERVED":
      return "bg-[#FAF3E6] text-[#78695B] border-[#E6DEC8]";
    default:
      return "bg-[#FFFDF9] text-[#5C3D26] border-[#E6DEC8]";
  }
}

function kitchenStatusLabel(status: WaiterKitchenTicket["kitchenStatus"]): string {
  switch (status) {
    case "QUEUED":
      return "Queued";
    case "PREPARING":
      return "Cooking";
    case "READY":
      return "Ready";
    case "SERVED":
      return "Served";
  }
}

/**
 * Renders per-order containers (`Order 1 · #ORD-...`, `Order 2 · #ORD-...`) so long
 * order numbers sit cleanly in each container header and dish names keep full row width.
 */
export function WaiterOrderGroupList({
  groupedKitchenOrders,
  isBusy,
  allUnservedItemsReady,
  servingVariable,
  isServingItem,
  onServeItem,
  variant,
}: WaiterOrderGroupListProps) {
  const isMobile = variant === "mobile";
  const containerTestId = isMobile
    ? "waiter-mobile-unified-chair-order"
    : "waiter-unified-chair-order";

  return (
    <div data-testid={containerTestId} className="space-y-3 min-w-0">
      {groupedKitchenOrders.map((group, groupIndex) => {
        const orderItemCount = group.tickets.reduce(
          (tSum, ticket) =>
            tSum + ticket.items.reduce((iSum, item) => iSum + item.quantity, 0),
          0,
        );

        return (
          <section
            key={group.orderId || `${group.orderNumber}-${groupIndex}`}
            data-testid={`${isMobile ? "waiter-mobile" : "waiter"}-order-group-${group.orderId}`}
            className={`rounded-2xl border border-[#E6DEC8] dark:border-[#43352A] p-3 space-y-2 min-w-0 ${
              isMobile
                ? "bg-[#FFFDF9] dark:bg-[#251D17] shadow-2xs"
                : "bg-[#FAF3E6]/80 dark:bg-[#2E241C]/80"
            }`}
          >
            {/* Order Group Header: Order 1 + #ORD-... + item count */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-dashed border-[#E6DEC8] dark:border-[#43352A] pb-2 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#8A5634] text-[#FFFDF9] text-[10px] font-extrabold tracking-wide shrink-0">
                  Order {groupIndex + 1}
                </span>
                <span className="font-mono text-[11px] font-bold text-[#78695B] dark:text-[#BFAEA0] break-all">
                  #{group.orderNumber}
                </span>
              </div>
              <span className="text-[10.5px] font-bold text-[#78695B] dark:text-[#D7CBB5] shrink-0 whitespace-nowrap">
                {orderItemCount} {orderItemCount === 1 ? "item" : "items"}
              </span>
            </div>

            {group.tickets.map((ticket) => (
              <ul
                key={ticket.id}
                data-testid={`${isMobile ? "waiter-mobile" : "waiter"}-kitchen-ticket-${ticket.id}`}
                className="space-y-1.5 min-w-0"
              >
                {ticket.items.map((item, index) => {
                  const itemStatus = item.kitchenStatus ?? ticket.kitchenStatus;
                  const servingThisItem =
                    isServingItem &&
                    servingVariable?.ticketId === ticket.id &&
                    servingVariable?.itemId === item.id;
                  const showServeBtn =
                    itemStatus === "READY" &&
                    Boolean(item.id) &&
                    !allUnservedItemsReady;

                  return (
                    <li
                      key={item.id ?? `${ticket.id}-item-${index}`}
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs sm:text-sm border border-[#E6DEC8]/70 dark:border-[#43352A]/70 min-w-0 ${
                        isMobile
                          ? "bg-[#FAF3E6] dark:bg-[#2E241C]"
                          : "bg-[#FFFDF9] dark:bg-[#251D17]"
                      }`}
                    >
                      <span
                        className={`min-w-0 flex-1 basis-[140px] font-extrabold leading-snug break-words ${
                          itemStatus === "SERVED"
                            ? "text-[#78695B] dark:text-[#BFAEA0]"
                            : "text-[#2B1F17] dark:text-[#F5EEE0]"
                        }`}
                      >
                        {item.quantity}× {item.name}
                      </span>

                      <div className="flex items-center gap-2 shrink-0 ml-auto">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap ${kitchenItemBadgeClass(
                            itemStatus,
                          )}`}
                        >
                          {kitchenStatusLabel(itemStatus)}
                        </span>

                        {showServeBtn && (
                          <button
                            type="button"
                            data-testid={`${isMobile ? "waiter-mobile" : "waiter"}-serve-item-${item.id}`}
                            disabled={isBusy}
                            onClick={() => onServeItem(ticket.id, item.id!)}
                            className="inline-flex min-h-[34px] items-center justify-center rounded-xl bg-[#2A7B46] px-3 py-1 text-xs font-extrabold text-[#FFFDF9] hover:bg-[#23663A] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                          >
                            {servingThisItem ? "Serving..." : "Serve"}
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ))}
          </section>
        );
      })}
    </div>
  );
}
