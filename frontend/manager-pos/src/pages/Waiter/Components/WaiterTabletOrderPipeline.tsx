import { CheckCheck, UtensilsCrossed } from "lucide-react";

import { formatInr, type OrderLineView } from "../../Table_Management/Types/Orders";
import {
  WAITER_BUTTON_SIZES,
  WAITER_ICON_SIZES,
  WAITER_THEME,
  WAITER_TYPOGRAPHY,
} from "../Config/WaiterTabletThemeConfig";
import { extractWaiterApiErrorMessage } from "../Services/WaiterTabletApi";
import type { WaiterKitchenTicket } from "../Types/waiterTablet.types";

export interface WaiterTabletOrderPipelineProps {
  isOccupied: boolean;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  groupedKitchenOrders: Array<{
    orderId: string;
    orderNumber: string;
    tickets: WaiterKitchenTicket[];
  }>;
  existingLines: OrderLineView[];
  shouldShowExistingLines: boolean;
  isBusy: boolean;
  servingVariable: { ticketId: string; itemId: string } | undefined;
  servingAllOrderNumber: string | undefined;
  isServingItem: boolean;
  isServingAll: boolean;
  onServeItem: (ticketId: string, itemId: string) => void;
  onServeAll: (
    orderNumber: string,
    items: Array<{ ticketId: string; itemId: string }>,
  ) => void;
  renderLineKitchenBadge: () => React.ReactNode;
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

function kitchenStatusClassName(
  status: WaiterKitchenTicket["kitchenStatus"],
): string {
  switch (status) {
    case "QUEUED":
      return "bg-[#FFFDF9] text-[#78695B] border-[#E6DEC8]";
    case "PREPARING":
      return "bg-[#FEF6E7] text-[#B56E18] border-[#F3D9A4]";
    case "READY":
      return "bg-[#EEF7F0] text-[#2A7B46] border-[#CBE3D1]";
    case "SERVED":
      return "bg-[#EEF7F0] text-[#2A7B46] border-[#CBE3D1]";
  }
}

export function WaiterTabletOrderPipeline({
  isOccupied,
  isLoading,
  isError,
  error,
  groupedKitchenOrders,
  existingLines,
  shouldShowExistingLines,
  isBusy,
  servingVariable,
  servingAllOrderNumber,
  isServingItem,
  isServingAll,
  onServeItem,
  onServeAll,
  renderLineKitchenBadge,
}: WaiterTabletOrderPipelineProps) {
  return (
    <section
      aria-label="Current table order"
      className="flex-1 flex flex-col gap-3 min-h-0"
    >
      <h3 className={WAITER_TYPOGRAPHY.sectionTitle}>
        Orders
      </h3>

      {isOccupied &&
      isLoading &&
      existingLines.length === 0 &&
      groupedKitchenOrders.length === 0 ? (
        <div className="flex flex-col gap-2 animate-pulse" role="status">
          <div className="h-[48px] rounded-2xl bg-[#FAF3E6]" />
          <div className="h-[48px] rounded-2xl bg-[#FAF3E6]" />
        </div>
      ) : isOccupied &&
        isError &&
        existingLines.length === 0 &&
        groupedKitchenOrders.length === 0 ? (
        <p className="text-xs font-semibold text-[#C53939]">
          {extractWaiterApiErrorMessage(
            error,
            "Unable to load existing order items.",
          )}
        </p>
      ) : groupedKitchenOrders.length > 0 ? (
        <div className="space-y-2">
          {groupedKitchenOrders.map((group) => {
            const unservedItems = group.tickets.flatMap((ticket) =>
              ticket.items
                .filter(
                  (item) => (item.kitchenStatus ?? ticket.kitchenStatus) !== "SERVED",
                )
                .map((item) => ({ ticket, item })),
            );
            const allUnservedItemsReady =
              unservedItems.length > 0 &&
              unservedItems.every(
                ({ ticket, item }) =>
                  Boolean(item.id) &&
                  (item.kitchenStatus ?? ticket.kitchenStatus) === "READY",
              );
            return (
              <section
                key={group.orderId}
                data-testid={`waiter-kitchen-order-${group.orderId}`}
                className={`space-y-2.5 rounded-2xl p-3.5 ${WAITER_THEME.surfaceAlt}`}
              >
                <header className="flex items-center justify-between gap-2">
                  <span className={`min-w-0 truncate ${WAITER_TYPOGRAPHY.sectionTitle}`}>
                    Order #{group.orderNumber}
                  </span>
                  {allUnservedItemsReady && (
                    <button
                      type="button"
                      data-testid={`waiter-serve-all-${group.orderId}`}
                      disabled={isBusy}
                      onClick={() =>
                        onServeAll(
                          group.orderNumber,
                          unservedItems.map(({ ticket, item }) => ({
                            ticketId: ticket.id,
                            itemId: item.id!,
                          })),
                        )
                      }
                      className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-[#2A7B46] px-4 py-2 text-xs font-extrabold text-[#FFFDF9] transition hover:bg-[#23663A] disabled:opacity-60 cursor-pointer"
                    >
                      <CheckCheck size={WAITER_ICON_SIZES.sm} aria-hidden="true" />
                      {isServingAll && servingAllOrderNumber === group.orderNumber
                        ? "Serving all..."
                        : "Serve All"}
                    </button>
                  )}
                </header>
                <div className="space-y-2">
                  {group.tickets.map((ticket) => (
                    <section
                      key={ticket.id}
                      data-testid={`waiter-kitchen-ticket-${ticket.id}`}
                      className="space-y-2.5 rounded-xl border border-[#E6DEC8] bg-[#FFFDF9]/80 p-3 dark:border-[#43352A] dark:bg-[#251D17]/70"
                    >
                      <header className="flex items-center justify-between gap-2">
                        <span
                          className={
                            `${WAITER_TYPOGRAPHY.kitchenTicketBadge} ` +
                            kitchenStatusClassName(ticket.kitchenStatus)
                          }
                        >
                          {kitchenStatusLabel(ticket.kitchenStatus)}
                        </span>
                      </header>
                      <ul className="space-y-2">
                        {ticket.items.map((item, index) => {
                          const itemStatus =
                            item.kitchenStatus ?? ticket.kitchenStatus;
                          const servingThisItem =
                            isServingItem &&
                            servingVariable?.ticketId === ticket.id &&
                            servingVariable?.itemId === item.id;
                          return (
                            <li
                              key={item.id ?? `${ticket.id}-item-${index}`}
                              className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 rounded-xl bg-[#FFFDF9]/75 dark:bg-[#251D17]/50 px-3 py-2 text-xs sm:text-sm"
                            >
                              <span
                                className={`min-w-0 truncate font-extrabold ${
                                  itemStatus === "SERVED"
                                    ? "text-[#78695B] dark:text-[#BFAEA0]"
                                    : "text-[#2B1F17] dark:text-[#F5EEE0]"
                                }`}
                              >
                                {item.quantity}× {item.name}
                              </span>
                              <span className={`shrink-0 ${WAITER_TYPOGRAPHY.kitchenItemStatus}`}>
                                {kitchenStatusLabel(itemStatus)}
                              </span>
                              {itemStatus === "READY" &&
                              item.id &&
                              !allUnservedItemsReady ? (
                                <button
                                  type="button"
                                  data-testid={`waiter-serve-item-${item.id}`}
                                  disabled={isBusy}
                                  onClick={() => onServeItem(ticket.id, item.id!)}
                                  className={WAITER_BUTTON_SIZES.serveAction}
                                >
                                  {servingThisItem ? "Serving..." : "Serve"}
                                </button>
                              ) : (
                                <span aria-hidden="true" />
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      ) : shouldShowExistingLines ? (
        <ul className="space-y-2">
          {existingLines.map((line) => (
            <li
              key={line.id}
              className="flex items-center justify-between gap-3 rounded-2xl border border-[#E6DEC8] bg-[#FAF3E6] p-3 dark:border-[#43352A] dark:bg-[#2E241C]"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1 text-xs font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
                  <span className="shrink-0 font-mono">{line.quantity}×</span>
                  <span className="truncate">{line.name}</span>
                </div>
                <p className="mt-0.5 font-mono text-[11px] text-[#78695B] dark:text-[#BFAEA0] tabular-nums">
                  {formatInr(line.lineTotal)}
                </p>
              </div>
              <div className="shrink-0">{renderLineKitchenBadge()}</div>
            </li>
          ))}
        </ul>
      ) : (
        <div className={`flex-1 min-h-[220px] rounded-2xl px-6 py-8 text-center flex flex-col items-center justify-center gap-3 ${WAITER_THEME.surfaceAlt}`}>
          <div className={`w-14 h-14 rounded-full flex items-center justify-center text-[#8A5634] dark:text-[#D7CBB5] shadow-xs ${WAITER_THEME.surfaceCard}`}>
            <UtensilsCrossed size={WAITER_ICON_SIZES.lg} aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <p className={WAITER_TYPOGRAPHY.sectionTitle}>
              {isOccupied ? "No kitchen tickets" : "No items added"}
            </p>
            <p className={WAITER_TYPOGRAPHY.muted}>
              {isOccupied
                ? "Kitchen ticket updates will appear here."
                : "Select items from the menu to place an order."}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
