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
  const hasMultipleOrders = groupedKitchenOrders.length > 1;
  const allUnservedItems = groupedKitchenOrders.flatMap((group) =>
    group.tickets.flatMap((ticket) =>
      ticket.items
        .filter(
          (item) => (item.kitchenStatus ?? ticket.kitchenStatus) !== "SERVED",
        )
        .map((item) => ({ group, ticket, item })),
    ),
  );
  const allUnservedItemsReady =
    allUnservedItems.length > 0 &&
    allUnservedItems.every(
      ({ ticket, item }) =>
        Boolean(item.id) &&
        (item.kitchenStatus ?? ticket.kitchenStatus) === "READY",
    );
  const combinedOrderNumbersLabel = groupedKitchenOrders
    .map((group) => `#${group.orderNumber}`)
    .join(", ");
  const totalKitchenItems = groupedKitchenOrders.reduce(
    (sum, group) =>
      sum +
      group.tickets.reduce(
        (tSum, ticket) =>
          tSum + ticket.items.reduce((iSum, item) => iSum + item.quantity, 0),
        0,
      ),
    0,
  );

  return (
    <section
      aria-label="Current chair bill items"
      className="flex-1 flex flex-col min-h-0 px-4 sm:px-5 pt-3.5 pb-4 gap-2.5"
    >
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <h3 className={WAITER_TYPOGRAPHY.sectionTitle}>
            Chair Order
          </h3>
          {groupedKitchenOrders.length > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] text-[10px] font-bold text-[#78695B] dark:text-[#D7CBB5] whitespace-nowrap">
              {hasMultipleOrders
                ? `${groupedKitchenOrders.length} orders combined • ${totalKitchenItems} items`
                : `${totalKitchenItems} ${totalKitchenItems === 1 ? "item" : "items"}`}
            </span>
          )}
        </div>

        {allUnservedItemsReady && (
          <button
            type="button"
            data-testid="waiter-serve-all-chair"
            disabled={isBusy}
            onClick={() =>
              onServeAll(
                groupedKitchenOrders.length === 1
                  ? groupedKitchenOrders[0].orderNumber
                  : combinedOrderNumbersLabel,
                allUnservedItems.map(({ ticket, item }) => ({
                  ticketId: ticket.id,
                  itemId: item.id!,
                })),
              )
            }
            className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#2A7B46] px-3.5 py-2 text-xs font-extrabold text-[#FFFDF9] whitespace-nowrap transition hover:bg-[#23663A] disabled:opacity-60 cursor-pointer shadow-2xs"
          >
            <CheckCheck size={WAITER_ICON_SIZES.sm} aria-hidden="true" />
            <span>
              {isServingAll &&
              Boolean(servingAllOrderNumber)
                ? "Serving all..."
                : "Serve All"}
            </span>
          </button>
        )}
      </div>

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
        <div className="flex-1 min-h-0 overflow-y-auto space-y-2.5 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
          <section
            data-testid="waiter-unified-chair-order"
            className={`space-y-2 rounded-2xl p-3.5 ${WAITER_THEME.surfaceAlt}`}
          >
            {groupedKitchenOrders.map((group) =>
              group.tickets.map((ticket) => (
                <ul
                  key={ticket.id}
                  data-testid={`waiter-kitchen-ticket-${ticket.id}`}
                  className="space-y-2"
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
                        className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 rounded-xl bg-[#FFFDF9] dark:bg-[#251D17] px-3 py-2.5 text-xs sm:text-sm border border-[#E6DEC8]/60 dark:border-[#43352A]/60"
                      >
                        <div className="min-w-0 flex-1 flex items-center gap-1.5">
                          <span
                            className={`min-w-0 truncate font-extrabold ${
                              itemStatus === "SERVED"
                                ? "text-[#78695B] dark:text-[#BFAEA0]"
                                : "text-[#2B1F17] dark:text-[#F5EEE0]"
                            }`}
                          >
                            {item.quantity}× {item.name}
                          </span>
                          {hasMultipleOrders && (
                            <span className="shrink-0 px-1.5 py-0.5 rounded bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] text-[10px] font-mono text-[#78695B] dark:text-[#BFAEA0] whitespace-nowrap">
                              #{group.orderNumber}
                            </span>
                          )}
                        </div>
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
                              data-testid={`waiter-serve-item-${item.id}`}
                              disabled={isBusy}
                              onClick={() => onServeItem(ticket.id, item.id!)}
                              className={WAITER_BUTTON_SIZES.serveAction}
                            >
                              {servingThisItem ? "Serving..." : "Serve"}
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )),
            )}
          </section>
        </div>
      ) : shouldShowExistingLines ? (
        <ul className="flex-1 min-h-0 overflow-y-auto space-y-2 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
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
