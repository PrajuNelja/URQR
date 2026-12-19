import {
  Armchair,
  ArrowLeft,
  Banknote,
  BellRing,
  CheckCheck,
  CreditCard,
  Plus,
  Smartphone,
  UtensilsCrossed,
  Wallet,
} from "lucide-react";

import { formatInr, type OrderLineView } from "../../Table_Management/Types/Orders";
import {
  FLOOR_STATE_META,
  WAITER_BUTTON_SIZES,
  WAITER_ICON_SIZES,
  WAITER_THEME,
  WAITER_TYPOGRAPHY,
  formatWaiterFloorChairLabel,
  getOrderSourceMeta,
} from "../Config/WaiterMobileConfig";
import { extractWaiterApiErrorMessage } from "../Services/WaiterMobileApi";
import { getCustomerBillCallMeta } from "../Services/WaiterTabletApiHelpers";
import type {
  BackendKitchenStatus,
  BackendOrderSource,
  BackendPaymentStatus,
  CustomerCallItem,
  FloorState,
  LiveTableStatusDto,
  PaymentSettlementMode,
  WaiterKitchenTicket,
} from "../Types/waiterMobile.types";

export interface WaiterMobileOrderDetailsProps {
  chair: LiveTableStatusDto;
  activeCall: CustomerCallItem | null;
  groupedKitchenOrders: Array<{
    orderId: string;
    orderNumber: string;
    tickets: WaiterKitchenTicket[];
  }>;
  existingLines: OrderLineView[];
  shouldShowExistingLines: boolean;
  isOccupied: boolean;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  isPaid: boolean;
  orderSource: BackendOrderSource | null;
  orderNumber: string | null;
  resolvedKitchenStatus: BackendKitchenStatus | null;
  resolvedPaymentStatus: BackendPaymentStatus | null;
  displayGrandTotal: number;
  subtotal: number | undefined;
  discountTotal?: number;
  taxTotal: number | undefined;
  paidTotal?: number;
  outstandingOrderCount: number;
  itemCountOverride?: number;
  allTableOrdersServed: boolean;
  tableOrdersSuccess: boolean;
  isBusy: boolean;
  servingVariable: { ticketId: string; itemId: string } | undefined;
  servingAllOrderNumber: string | undefined;
  isServingItem: boolean;
  isServingAll: boolean;
  submitError: string | null;
  onBackToFloor: () => void;
  onAddItems: () => void;
  onAttendCall?: (callId: string) => void;
  onServeItem: (ticketId: string, itemId: string) => void;
  onServeAll: (
    orderNumber: string,
    items: Array<{ ticketId: string; itemId: string }>,
  ) => void;
  onOpenPayment: (mode?: PaymentSettlementMode) => void;
  onVacate?: () => void;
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

function renderLineKitchenBadge(status: BackendKitchenStatus | null) {
  switch (status) {
    case "QUEUED":
      return (
        <span className="px-2 py-0.5 rounded-lg bg-[#FFFDF9] dark:bg-[#251D17] text-[#78695B] border border-[#E6DEC8] dark:border-[#43352A] text-[11px] font-bold">
          Queued
        </span>
      );
    case "PREPARING":
      return (
        <span className="px-2 py-0.5 rounded-lg bg-[#FEF6E7] text-[#B56E18] border border-[#F3D9A4] text-[11px] font-bold">
          Cooking
        </span>
      );
    case "READY":
      return (
        <span className="px-2 py-0.5 rounded-lg bg-[#EEF7F0] text-[#2A7B46] border border-[#CBE3D1] text-[11px] font-bold">
          Ready
        </span>
      );
    case "SERVED":
      return (
        <span className="px-2 py-0.5 rounded-lg bg-[#EEF7F0] text-[#2A7B46] border border-[#CBE3D1] text-[11px] font-bold">
          Served ✓
        </span>
      );
    default:
      return null;
  }
}

export function WaiterMobileOrderDetails({
  chair,
  activeCall,
  groupedKitchenOrders,
  existingLines,
  shouldShowExistingLines,
  isOccupied,
  isLoading,
  isError,
  error,
  isPaid,
  orderSource,
  orderNumber,
  resolvedKitchenStatus,
  resolvedPaymentStatus,
  displayGrandTotal,
  subtotal,
  discountTotal = 0,
  taxTotal,
  paidTotal = 0,
  outstandingOrderCount,
  itemCountOverride,
  allTableOrdersServed,
  tableOrdersSuccess,
  isBusy,
  servingVariable,
  servingAllOrderNumber,
  isServingItem,
  isServingAll,
  submitError,
  onBackToFloor,
  onAddItems,
  onAttendCall,
  onServeItem,
  onServeAll,
  onOpenPayment,
  onVacate,
}: WaiterMobileOrderDetailsProps) {
  const chairLabel = formatWaiterFloorChairLabel(chair.tableCode);
  const allTickets = groupedKitchenOrders.flatMap((g) => g.tickets);
  const hasCooking = allTickets.some(
    (t) => t.kitchenStatus === "QUEUED" || t.kitchenStatus === "PREPARING",
  );
  const hasReady = allTickets.some((t) => t.kitchenStatus === "READY");
  const effectiveFloorState: FloorState = hasCooking
    ? "COOKING"
    : hasReady
      ? "READY"
      : chair.floorState === "FREE" && groupedKitchenOrders.length > 0
        ? "COOKING"
        : chair.floorState;

  const stateMeta = FLOOR_STATE_META[effectiveFloorState];
  const sourceMeta = getOrderSourceMeta(orderSource);
  const itemCount =
    itemCountOverride ?? existingLines.reduce((sum, l) => sum + l.quantity, 0);
  const hasOrders =
    isOccupied || groupedKitchenOrders.length > 0 || outstandingOrderCount > 0;
  const billCallMeta = getCustomerBillCallMeta(activeCall);
  const isCustomerCashCall = billCallMeta.isBillSettlement;
  const BillCallIcon = !isCustomerCashCall
    ? BellRing
    : billCallMeta.requestedMode === "UPI"
      ? Smartphone
      : billCallMeta.requestedMode === "CARD"
        ? CreditCard
        : billCallMeta.requestedMode === "CASH"
          ? Banknote
          : Wallet;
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
  const headerOrderLabel = orderNumber
    ? orderNumber.startsWith("Single Bill")
      ? orderNumber
      : `#${orderNumber}`
    : null;

  return (
    <section
      data-testid="waiter-mobile-order-details"
      aria-label={`Order details for chair ${chairLabel}`}
      className="h-dvh flex flex-col bg-[#FAF3E6] dark:bg-[#1A1410] overflow-hidden"
    >
      {/* Pinned Top Bar: Icon-only Back + Chair C01 + Status */}
      <header className="shrink-0 bg-[#FFFDF9]/98 dark:bg-[#251D17]/98 border-b border-[#E6DEC8] dark:border-[#43352A] pt-[env(safe-area-inset-top)] shadow-2xs">
        <div className="max-w-2xl mx-auto px-3.5 py-3 flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            data-testid="waiter-mobile-order-back-btn"
            onClick={onBackToFloor}
            aria-label="Back to Floor"
            className="w-9 h-9 rounded-xl bg-[#FAF3E6] dark:bg-[#2E241C] hover:bg-[#F5ECE4] text-[#2B1F17] dark:text-[#F5EEE0] border border-[#E6DEC8] dark:border-[#43352A] inline-flex items-center justify-center transition shrink-0 cursor-pointer"
          >
            <ArrowLeft size={19} strokeWidth={2.2} aria-hidden="true" />
          </button>

          <div className="flex items-center gap-2 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-center text-[#8A5634] shrink-0">
              <Armchair size={17} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h2 className="text-sm sm:text-base font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] leading-none">
                  {chairLabel}
                </h2>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border inline-flex items-center gap-1 ${stateMeta.badgeClass}`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${stateMeta.dotClass}`} />
                  {stateMeta.label}
                </span>
              </div>
              <div className="flex items-center gap-1.5 mt-1 min-w-0">
                {headerOrderLabel && (
                  <span className="text-[11px] font-mono text-[#78695B] dark:text-[#BFAEA0] whitespace-nowrap truncate">
                    {headerOrderLabel}
                  </span>
                )}
                {sourceMeta && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase border leading-none shrink-0 ${sourceMeta.badgeClass}`}
                  >
                    {sourceMeta.label}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Active Customer Assistance Banner (if chair has an open call) */}
      {activeCall && onAttendCall && (
        <div
          data-testid="waiter-mobile-customer-waiting-banner"
          className={`shrink-0 border-b ${
            billCallMeta.innerBoxClass
          }`}
        >
          <div className="max-w-2xl mx-auto px-3.5 py-2.5 space-y-2">
            <div className="flex flex-wrap items-start justify-between gap-2.5">
              <div className="flex items-start gap-2.5 min-w-0 flex-1 basis-[210px]">
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 text-[#FFFDF9] ${
                    billCallMeta.accentBgClass
                  }`}
                >
                  <BillCallIcon size={14} aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                    <p
                      className={`text-[11px] font-extrabold leading-snug break-words ${
                        billCallMeta.titleTextClass
                      }`}
                    >
                      {billCallMeta.orderBannerTitle}
                    </p>
                    <span className="text-[10px] font-mono text-[#78695B] shrink-0 whitespace-nowrap">
                      {headerOrderLabel ? `${headerOrderLabel} • ` : ""}
                      {activeCall.timestamp}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-[#2B1F17] break-words mt-0.5">
                    {activeCall.message}
                  </p>
                  <p className={`text-[11px] font-bold mt-0.5 ${billCallMeta.titleTextClass}`}>
                    Customer is waiting for your response / payment option
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onAttendCall(activeCall.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer shrink-0 whitespace-nowrap ml-auto ${
                  billCallMeta.outlineBtnClass
                }`}
              >
                Attend Call
              </button>
            </div>
            {isCustomerCashCall && allTableOrdersServed && tableOrdersSuccess && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#F3D9A4]/70">
                <span className="text-[10.5px] font-bold text-[#7C4A0B] mr-1">
                  Respond with:
                </span>
                {(["CASH", "UPI", "CARD"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    data-testid={`waiter-mobile-quick-mode-${mode}`}
                    onClick={() => onOpenPayment(mode)}
                    className="px-2.5 py-1 rounded-lg border border-[#F3D9A4] bg-[#FFFDF9] hover:bg-[#FAF3E6] text-[11px] font-extrabold text-[#92400E] cursor-pointer transition"
                  >
                    {mode === "UPI" ? "UPI QR" : mode === "CARD" ? "Card" : "Cash"}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Scrollable Unified Chair Order Pipeline */}
      <main className="flex-1 min-h-0 overflow-y-auto w-full max-w-2xl mx-auto px-3.5 pt-3.5 pb-[16px] flex flex-col gap-3 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h3 className={WAITER_TYPOGRAPHY.sectionTitle}>Chair Order</h3>
            {groupedKitchenOrders.length > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-[#FFFDF9] dark:bg-[#251D17] border border-[#E6DEC8] dark:border-[#43352A] text-[10px] font-bold text-[#78695B] dark:text-[#BFAEA0] whitespace-nowrap">
                {hasMultipleOrders
                  ? `${groupedKitchenOrders.length} orders combined • ${totalKitchenItems} items`
                  : `${totalKitchenItems} ${totalKitchenItems === 1 ? "item" : "items"}`}
              </span>
            )}
          </div>

          {allUnservedItemsReady && (
            <button
              type="button"
              data-testid="waiter-mobile-serve-all-chair"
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
              className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#2A7B46] px-3.5 py-1.5 text-xs font-extrabold text-[#FFFDF9] whitespace-nowrap transition hover:bg-[#23663A] disabled:opacity-60 cursor-pointer shadow-2xs"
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

        {hasOrders &&
        isLoading &&
        existingLines.length === 0 &&
        groupedKitchenOrders.length === 0 ? (
          <div className="space-y-2.5 animate-pulse" role="status">
            <div className="h-[96px] rounded-[12px] bg-[#FFFDF9] border border-[#E6DEC8]" />
            <div className="h-[96px] rounded-[12px] bg-[#FFFDF9] border border-[#E6DEC8]" />
          </div>
        ) : hasOrders &&
          isError &&
          existingLines.length === 0 &&
          groupedKitchenOrders.length === 0 ? (
          <div className="rounded-[12px] border border-[#F3D9A4] bg-[#FEF6E7] p-[16px]">
            <p className="text-xs font-semibold text-[#92400E]">
              {extractWaiterApiErrorMessage(
                error,
                "Unable to load existing order items.",
              )}
            </p>
          </div>
        ) : groupedKitchenOrders.length > 0 ? (
          <section
            data-testid="waiter-mobile-unified-chair-order"
            className="rounded-2xl bg-[#FFFDF9] dark:bg-[#251D17] border border-[#E6DEC8] dark:border-[#43352A] p-3.5 space-y-2 shadow-2xs"
          >
            {groupedKitchenOrders.map((group) =>
              group.tickets.map((ticket) => (
                <ul
                  key={ticket.id}
                  data-testid={`waiter-mobile-kitchen-ticket-${ticket.id}`}
                  className="space-y-2"
                >
                  {ticket.items.map((item, index) => {
                    const itemStatus =
                      item.kitchenStatus ?? ticket.kitchenStatus;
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
                        className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl bg-[#FAF3E6] dark:bg-[#2E241C] px-3 py-2.5 text-xs sm:text-sm border border-[#E6DEC8]/70 dark:border-[#43352A]/70"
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
                            <span className="shrink-0 px-1.5 py-0.5 rounded bg-[#FFFDF9] dark:bg-[#251D17] border border-[#E6DEC8] dark:border-[#43352A] text-[10px] font-mono text-[#78695B] dark:text-[#BFAEA0] whitespace-nowrap">
                              #{group.orderNumber}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0 ml-auto">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap ${
                              itemStatus === "READY"
                                ? "bg-[#EEF7F0] text-[#2A7B46] border-[#CBE3D1]"
                                : itemStatus === "PREPARING"
                                  ? "bg-[#FEF6E7] text-[#B56E18] border-[#F3D9A4]"
                                  : itemStatus === "SERVED"
                                    ? "bg-[#FFFDF9] text-[#78695B] border-[#E6DEC8]"
                                    : "bg-[#FFFDF9] text-[#5C3D26] border-[#E6DEC8]"
                            }`}
                          >
                            {kitchenStatusLabel(itemStatus)}
                          </span>

                          {showServeBtn && (
                            <button
                              type="button"
                              data-testid={`waiter-mobile-serve-item-${item.id}`}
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
        ) : shouldShowExistingLines ? (
          <ul className="space-y-2">
            {existingLines.map((line) => (
              <li
                key={line.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9] p-3.5 dark:border-[#43352A] dark:bg-[#251D17]"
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
                <div className="shrink-0">
                  {renderLineKitchenBadge(resolvedKitchenStatus)}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex-1 min-h-[240px] rounded-[14px] border border-[#E6DEC8] bg-[#FFFDF9] dark:border-[#43352A] dark:bg-[#251D17] p-[28px] flex flex-col items-center justify-center text-center gap-3">
            <div className="w-14 h-14 rounded-full bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] flex items-center justify-center text-[#8A5634]">
              <UtensilsCrossed size={24} aria-hidden="true" />
            </div>
            <div className="space-y-1 max-w-xs">
              <p className="text-sm font-extrabold text-[#2B1F17] dark:text-[#F5EEE0]">
                No orders yet for {chairLabel}
              </p>
              <p className="text-xs text-[#78695B] dark:text-[#BFAEA0]">
                Tap Add Items above to place a new KOT order.
              </p>
            </div>
          </div>
        )}
      </main>

      {/* Pinned Bill Summary & Payment Action (enabled only after serving all items) */}
      <footer className="shrink-0 border-t border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] px-3.5 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
        <div className="max-w-2xl mx-auto space-y-2.5">
          <div
            data-testid="waiter-mobile-chair-bill-summary"
            className={`px-3.5 py-3 flex items-center justify-between gap-3 ${WAITER_THEME.summaryDarkBox}`}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs text-[#D7CBB5] font-mono">
                  {hasOrders
                    ? outstandingOrderCount > 1
                      ? `Single Chair Bill • ${outstandingOrderCount} orders • ${itemCount} item(s)`
                      : `${headerOrderLabel ? `${headerOrderLabel} • ` : ""}${itemCount} item(s)`
                    : "No Active Order"}
                </span>
                {resolvedPaymentStatus && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                      isPaid
                        ? "bg-[#EEF7F0] text-[#2A7B46]"
                        : "bg-[#FEF6E7] text-[#B56E18]"
                    }`}
                  >
                    {resolvedPaymentStatus}
                  </span>
                )}
              </div>
              <div className="flex items-baseline gap-2 mt-1 flex-wrap">
                <span className={WAITER_TYPOGRAPHY.priceLg}>
                  {formatInr(hasOrders ? displayGrandTotal : 0)}
                </span>
                {hasOrders && subtotal !== undefined && taxTotal !== undefined && (
                  <span className="text-[11px] font-mono text-[#D7CBB5] tabular-nums">
                    (Sub {formatInr(subtotal)}
                    {discountTotal > 0 ? ` − Disc ${formatInr(discountTotal)}` : ""}
                    {" + "}Tax {formatInr(taxTotal)}
                    {paidTotal > 0 ? ` − Paid ${formatInr(paidTotal)}` : ""})
                  </span>
                )}
              </div>
            </div>

            {allTableOrdersServed && (
              <div
                data-testid="waiter-mobile-order-delivery-state"
                className="px-2.5 py-1.5 rounded-xl bg-[#4A3B31] text-[#D7CBB5] text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
              >
                <CheckCheck size={14} aria-hidden="true" />
                <span>Ready ({outstandingOrderCount})</span>
              </div>
            )}
          </div>

          {submitError && (
            <p
              role="alert"
              data-testid="waiter-mobile-order-error"
              className={WAITER_THEME.errorBanner}
            >
              {submitError}
            </p>
          )}

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              data-testid="waiter-mobile-add-items-btn"
              onClick={onAddItems}
              disabled={isBusy}
              className="flex-1 min-h-[48px] px-3 py-3 rounded-xl border-2 border-[#8A5634]/45 bg-[#FAF3E6] hover:bg-[#F5ECE4] text-[#8A5634] dark:bg-[#2E241C] dark:text-[#F3D9A4] dark:border-[#8A5634]/60 text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-60"
            >
              <Plus size={16} aria-hidden="true" />
              <span>Add Items</span>
            </button>

            {(chair.floorState === "VACATE_PENDING" || (isPaid && outstandingOrderCount === 0)) && onVacate ? (
              <button
                type="button"
                data-testid="waiter-mobile-vacate-btn"
                disabled={isBusy}
                onClick={onVacate}
                className={`flex-[1.4] inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-[16px] py-3 text-xs sm:text-sm font-extrabold transition cursor-pointer ${WAITER_THEME.successBtn} shadow-sm`}
              >
                <CheckCheck size={WAITER_ICON_SIZES.md} aria-hidden="true" />
                <span>Vacate Chair</span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="waiter-mobile-payment-btn"
                disabled={!tableOrdersSuccess || !allTableOrdersServed || isBusy}
                onClick={() => onOpenPayment()}
                className={`flex-[1.4] inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-[16px] py-3 text-xs sm:text-sm font-extrabold transition cursor-pointer ${
                  allTableOrdersServed && !isBusy
                    ? `${isCustomerCashCall ? billCallMeta.buttonClass : WAITER_THEME.successBtn} shadow-sm`
                    : isCustomerCashCall
                      ? `cursor-not-allowed border ${billCallMeta.pillClass}`
                      : "cursor-not-allowed border border-[#D7CBB5] bg-[#E6DEC8] text-[#78695B] dark:border-[#43352A] dark:bg-[#382A20] dark:text-[#9E8E7E]"
                }`}
              >
                {isCustomerCashCall ? (
                  <BillCallIcon size={WAITER_ICON_SIZES.md} aria-hidden="true" />
                ) : (
                  <Wallet size={WAITER_ICON_SIZES.md} aria-hidden="true" />
                )}
                <span>
                  {allTableOrdersServed
                    ? isCustomerCashCall
                      ? billCallMeta.bottomBtnLabel
                      : "Payment"
                    : isCustomerCashCall
                      ? billCallMeta.pendingServeLabel
                      : "Payment Pending"}
                </span>
              </button>
            )}
          </div>
        </div>
      </footer>
    </section>
  );
}
