import { CheckCheck, UtensilsCrossed } from "lucide-react";

import { formatInr, type OrderLineView } from "../../Table_Management/Types/Orders";
import {
  WAITER_ICON_SIZES,
  WAITER_THEME,
  WAITER_TYPOGRAPHY,
} from "../Config/WaiterTabletThemeConfig";
import { extractWaiterApiErrorMessage } from "../Services/WaiterTabletApi";
import type { WaiterKitchenTicket } from "../Types/waiterTablet.types";
import { WaiterOrderGroupList } from "./WaiterOrderGroupList";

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
  renderLineKitchenBadge: (line: OrderLineView) => React.ReactNode;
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
      className="flex-1 flex flex-col min-h-0 min-w-0 px-4 sm:px-5 pt-3.5 pb-3 gap-2.5"
    >
      <div className="shrink-0 flex flex-nowrap items-center justify-between gap-2 min-w-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <h3 className={`${WAITER_TYPOGRAPHY.sectionTitle} shrink-0`}>Chair Order</h3>
          {groupedKitchenOrders.length > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] text-[10px] font-bold text-[#78695B] dark:text-[#D7CBB5] whitespace-nowrap truncate min-w-0">
              {hasMultipleOrders
                ? `${groupedKitchenOrders.length} orders • ${totalKitchenItems} items`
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
            className="inline-flex min-h-[34px] lg:min-h-[38px] xl:min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#2A7B46] px-2.5 lg:px-3.5 py-1.5 text-[11px] lg:text-xs xl:text-sm font-extrabold text-[#FFFDF9] whitespace-nowrap transition hover:bg-[#23663A] disabled:opacity-60 cursor-pointer shadow-2xs"
          >
            <CheckCheck size={WAITER_ICON_SIZES.sm} aria-hidden="true" />
            <span>
              {isServingAll && Boolean(servingAllOrderNumber)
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
        <p className="text-xs font-semibold text-[#C53939] break-words [overflow-wrap:anywhere]">
          {extractWaiterApiErrorMessage(
            error,
            "Unable to load existing order items.",
          )}
        </p>
      ) : groupedKitchenOrders.length > 0 ? (
        <div className="flex-1 min-h-0 overflow-y-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
          <WaiterOrderGroupList
            variant="tablet"
            groupedKitchenOrders={groupedKitchenOrders}
            isBusy={isBusy}
            allUnservedItemsReady={allUnservedItemsReady}
            servingVariable={servingVariable}
            isServingItem={isServingItem}
            onServeItem={onServeItem}
          />
        </div>
      ) : shouldShowExistingLines ? (
        <ul className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden space-y-2 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
          {existingLines.map((line) => (
            <li
              key={line.id}
              className="flex items-center justify-between gap-3 rounded-2xl border border-[#E6DEC8] bg-[#FAF3E6] p-3 min-w-0 overflow-hidden dark:border-[#43352A] dark:bg-[#2E241C]"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-start gap-1.5 text-xs sm:text-sm font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] min-w-0">
                  <span className="shrink-0 font-mono">{line.quantity}×</span>
                  <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{line.name}</span>
                </div>
                <p className="mt-0.5 font-mono text-[11px] text-[#78695B] dark:text-[#BFAEA0] tabular-nums">
                  {formatInr(line.lineTotal)}
                </p>
              </div>
              <div className="shrink-0">{renderLineKitchenBadge(line)}</div>
            </li>
          ))}
        </ul>
      ) : (
        <div className={`flex-1 min-h-[160px] flex flex-col items-center justify-center rounded-2xl border border-[#E6DEC8] dark:border-[#43352A] ${WAITER_THEME.surfaceAlt} p-5 text-center gap-2`}>
          <div className="w-11 h-11 rounded-full bg-[#FFFDF9] dark:bg-[#251D17] border border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-center text-[#8A5634]">
            <UtensilsCrossed size={20} aria-hidden="true" />
          </div>
          <p className="text-xs font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
            No items ordered yet
          </p>
          <p className="text-[11px] text-[#78695B] dark:text-[#BFAEA0]">
            Select items on the right to place a KOT for this chair.
          </p>
        </div>
      )}
    </section>
  );
}
