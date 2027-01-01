import { MergedBillChairs } from "./MergedBillChairs";
import { useEffect } from "react";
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
  WAITER_ICON_SIZES,
  WAITER_THEME,
  WAITER_TYPOGRAPHY,
  formatWaiterFloorChairLabel,
  getOrderSourceMeta,
} from "../Config/WaiterMobileConfig";
import { extractWaiterApiErrorMessage } from "../Services/WaiterMobileApi";
import { getCustomerBillCallMeta } from "../Services/WaiterTabletApiHelpers";
import {
  WaiterChairCancellationBanner,
  WaiterOrderGroupList,
} from "./WaiterOrderGroupList";
import { WaiterChairOperationsControl } from "./WaiterChairOperationsControl";
import { OrderCourseControl } from "../../../components/Operations/OrderCourseControl";
import { WaiterOrderItemCancelControl } from "../../../components/Operations/WaiterOrderItemCancelControl";
import type {
  BackendKitchenStatus,
  BackendOrderSource,
  BackendPaymentStatus,
  CustomerCallItem,
  FloorState,
  LiveTableStatusDto,
  PaymentSettlementMode,
  WaiterChairCancellationNotice,
  WaiterKitchenTicket,
} from "../Types/waiterMobile.types";

export interface WaiterMobileOrderDetailsProps {
  chair: LiveTableStatusDto;
  assignedChairs?: LiveTableStatusDto[];
  activeCall: CustomerCallItem | null;
  chairCancellations?: WaiterChairCancellationNotice[];
  hasUnvacatedCancel?: boolean;
  onDismissCancellation?: (orderId: string) => void;
  groupedKitchenOrders: Array<{
    orderId: string;
    orderNumber: string;
    tickets: WaiterKitchenTicket[];
  }>;
  separatePayment?: React.ReactNode;
  courseOrders?: Array<{ id: string; orderNumber: string; items: OrderLineView[]; paymentStatus: "UNPAID" | "PARTIAL" | "PAID" }>;
  heldItemIds?: ReadonlySet<string>;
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
  displayGrandTotal?: number;
  subtotal: number | undefined;
  discountTotal?: number;
  taxTotal: number | undefined;
  paidTotal?: number;
  outstandingOrderCount: number;
  itemCountOverride?: number;
  allTableOrdersServed: boolean;
  tableOrdersSuccess: boolean;
  isBusy: boolean;
  isOffline?: boolean;
  servingVariable: { ticketId: string; itemId: string } | undefined;
  servingAllOrderNumber: string | undefined;
  isServingItem: boolean;
  isServingAll: boolean;
  submitError: string | null;
  onBackToFloor: () => void;
  onSelectGroupChair?: (chairCode: string) => void;
  onTransferComplete?: (targetChairCode: string) => void;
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
  assignedChairs = [],
  activeCall,
  chairCancellations = [],
  hasUnvacatedCancel = false,
  onDismissCancellation,
  groupedKitchenOrders,
  separatePayment,
  courseOrders = [],
  heldItemIds,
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
  outstandingOrderCount,
  allTableOrdersServed,
  tableOrdersSuccess,
  isBusy,
  isOffline = false,
  servingVariable,
  servingAllOrderNumber,
  isServingItem,
  isServingAll,
  submitError,
  onBackToFloor,
  onSelectGroupChair,
  onTransferComplete,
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

  const chairKey = chair.tableCode;
  const noticeIdsKey = chairCancellations.map((c) => c.orderId).join("|");

  // Waiter reads the chair cancellation notice once: auto-clear after viewing for 8s.
  useEffect(() => {
    if (chairCancellations.length === 0 || !onDismissCancellation) {
      return;
    }
    const ids = chairCancellations.map((c) => c.orderId);
    const timer = window.setTimeout(() => {
      for (const id of ids) {
        onDismissCancellation(id);
      }
    }, 8000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chairKey, noticeIdsKey, onDismissCancellation]);

  const handleBackAfterReading = () => {
    if (onDismissCancellation && chairCancellations.length > 0) {
      for (const notice of chairCancellations) {
        onDismissCancellation(notice.orderId);
      }
    }
    onBackToFloor();
  };

  return (
    <section
      data-testid="waiter-mobile-order-details"
      aria-label={`Order details for chair ${chairLabel}`}
      className="h-[calc(100dvh-var(--pos-network-banner-height,0px))] flex flex-col bg-[#FAF3E6] dark:bg-[#1A1410] overflow-hidden"
    >
      {/* Pinned Top Bar: Back + Chair Label + Single Non-Wrapping Status Badge */}
      <header className="shrink-0 bg-[#FFFDF9]/98 dark:bg-[#251D17]/98 border-b border-[#E6DEC8] dark:border-[#43352A] pt-[env(safe-area-inset-top)] shadow-2xs">
        <div className="max-w-2xl mx-auto px-3.5 py-3 flex flex-nowrap items-center justify-between gap-2.5 min-w-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              data-testid="waiter-mobile-order-back-btn"
              onClick={handleBackAfterReading}
              aria-label="Back to Floor"
              className="w-9 h-9 rounded-xl bg-[#FAF3E6] dark:bg-[#2E241C] hover:bg-[#F5ECE4] text-[#2B1F17] dark:text-[#F5EEE0] border border-[#E6DEC8] dark:border-[#43352A] inline-flex items-center justify-center transition shrink-0 cursor-pointer"
            >
              <ArrowLeft size={19} strokeWidth={2.2} aria-hidden="true" />
            </button>

            <div className="w-10 h-10 rounded-xl bg-[#FAF3E6] dark:bg-[#2E241C] border border-[#E6DEC8] dark:border-[#43352A] flex items-center justify-center text-[#8A5634] shrink-0">
              <Armchair size={21} strokeWidth={2} aria-hidden="true" />
            </div>

            <div className="min-w-0 flex-1">
              <h2 className="text-sm sm:text-base font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] leading-tight truncate">
                {chairLabel}
              </h2>
              {(headerOrderLabel || sourceMeta) && (
                <p className="text-[11px] font-mono text-[#78695B] dark:text-[#BFAEA0] leading-tight truncate mt-0.5">
                  {[headerOrderLabel, sourceMeta?.label ?? null]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              )}
            </div>
          </div>

          <span
            className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold border inline-flex items-center gap-1 shrink-0 whitespace-nowrap leading-none ${stateMeta.badgeClass}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${stateMeta.dotClass}`} />
            {heldItemIds?.size && !hasCooking && effectiveFloorState !== "READY" ? "Held" : stateMeta.label}
          </span>
          <WaiterChairOperationsControl
            sourceChairCode={chair.tableCode}
            assignedChairs={assignedChairs}
            isOnline={!isOffline}
            onTransferComplete={onTransferComplete}
          />
        </div>
        <MergedBillChairs table={chair} assigned={assignedChairs} onSelectGroupChair={onSelectGroupChair} />
      </header>

      {/* Inline Manager Order Cancellation Banner (persistent per chair, not toast) */}
      <WaiterChairCancellationBanner
        cancellations={chairCancellations}
        onDismiss={onDismissCancellation}
        variant="mobile"
      />

      {/* Active Customer Assistance Banner (if chair has an open call) */}
      {activeCall && onAttendCall && (
        <div
          data-testid="waiter-mobile-customer-waiting-banner"
          className={`shrink-0 border-b overflow-hidden min-w-0 ${
            billCallMeta.innerBoxClass
          }`}
        >
          <div className="max-w-2xl mx-auto px-3.5 py-2.5 space-y-2 min-w-0">
            <div className="flex flex-wrap items-start justify-between gap-2.5 min-w-0">
              <div className="flex items-start gap-2.5 min-w-0 flex-1 basis-[210px]">
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 text-[#FFFDF9] ${
                    billCallMeta.accentBgClass
                  }`}
                >
                  <BillCallIcon size={14} aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 min-w-0">
                    <p
                      className={`text-[11px] font-extrabold leading-snug break-words [overflow-wrap:anywhere] min-w-0 ${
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
                  <p className="text-xs font-semibold text-[#2B1F17] break-words [overflow-wrap:anywhere] mt-0.5">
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
          </div>
        </div>
      )}

      {/* Scrollable Unified Chair Order Pipeline */}
      <main className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden w-full max-w-2xl mx-auto px-3.5 pt-3.5 pb-[16px] flex flex-col gap-3 min-w-0 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
        <div className="flex flex-nowrap items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <h3 className={`${WAITER_TYPOGRAPHY.sectionTitle} shrink-0`}>Chair Order</h3>
            {groupedKitchenOrders.length > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-[#FFFDF9] dark:bg-[#251D17] border border-[#E6DEC8] dark:border-[#43352A] text-[10px] font-bold text-[#78695B] dark:text-[#BFAEA0] whitespace-nowrap truncate min-w-0">
                {hasMultipleOrders
                  ? `${groupedKitchenOrders.length} orders • ${totalKitchenItems} items`
                  : `${totalKitchenItems} ${totalKitchenItems === 1 ? "item" : "items"}`}
              </span>
            )}
          </div>

          {allUnservedItemsReady && (
            <button
              type="button"
              data-testid="waiter-mobile-serve-all-chair"
              disabled={isBusy || isOffline}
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
              className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#2A7B46] px-3 py-1.5 text-xs font-extrabold text-[#FFFDF9] whitespace-nowrap transition hover:bg-[#23663A] disabled:opacity-60 cursor-pointer shadow-2xs"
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

        {separatePayment}
        {courseOrders.map((courseOrder) => (
          <div key={courseOrder.id}>
            <OrderCourseControl orderId={courseOrder.id} orderNumber={courseOrder.orderNumber} />
            <WaiterOrderItemCancelControl order={courseOrder} />
          </div>
        ))}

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
          <div className="flex w-full min-w-0 items-center rounded-2xl border border-[#F3D9A4] bg-[#FEF6E7] px-3 py-2">
            <p className="text-[11px] font-semibold text-[#92400E] break-words [overflow-wrap:anywhere] min-w-0 flex-1">
              {extractWaiterApiErrorMessage(
                error,
                "Unable to load existing order items.",
              )}
            </p>
          </div>
        ) : groupedKitchenOrders.length > 0 ? (
          <WaiterOrderGroupList
            variant="mobile"
            groupedKitchenOrders={groupedKitchenOrders}
            isBusy={isBusy || isOffline}
            allUnservedItemsReady={allUnservedItemsReady}
            servingVariable={servingVariable}
            isServingItem={isServingItem}
            onServeItem={onServeItem}
          />
        ) : shouldShowExistingLines ? (
          <ul className="space-y-2 min-w-0">
            {existingLines.map((line) => (
              <li
                key={line.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9] p-3.5 min-w-0 overflow-hidden dark:border-[#43352A] dark:bg-[#251D17]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-1 text-xs font-extrabold text-[#2B1F17] dark:text-[#F5EEE0] min-w-0">
                    <span className="shrink-0 font-mono">{line.quantity}×</span>
                    <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{line.name}</span>
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] text-[#78695B] dark:text-[#BFAEA0] tabular-nums">
                    {formatInr(line.lineTotal)}
                  </p>
                </div>
                <div className="shrink-0">
                  {heldItemIds?.has(line.id) ? "Held" : renderLineKitchenBadge(resolvedKitchenStatus)}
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

      {/* Compact Footer Action Row (Add Items + Payment · Total) */}
      <footer className="shrink-0 border-t border-[#E6DEC8] dark:border-[#43352A] bg-[#FFFDF9] dark:bg-[#251D17] px-3.5 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
        <div className="max-w-2xl mx-auto space-y-2.5">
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
              className="flex-1 min-h-[48px] px-3 py-3 rounded-xl border-2 border-[#8A5634]/45 bg-[#FAF3E6] hover:bg-[#F5ECE4] text-[#8A5634] dark:bg-[#2E241C] dark:text-[#F3D9A4] dark:border-[#8A5634]/60 text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <Plus size={16} aria-hidden="true" />
              <span>Add Items</span>
            </button>

            {(chair.floorState === "VACATE_PENDING" ||
              (isPaid && outstandingOrderCount === 0) ||
              (!isOccupied &&
                (hasUnvacatedCancel || chairCancellations.length > 0))) &&
            onVacate ? (
              <button
                type="button"
                data-testid="waiter-mobile-vacate-btn"
                disabled={isBusy || isOffline}
                onClick={onVacate}
                className={`flex-[1.4] inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs sm:text-sm font-extrabold transition cursor-pointer ${WAITER_THEME.successBtn} shadow-sm whitespace-nowrap`}
              >
                <CheckCheck size={WAITER_ICON_SIZES.md} aria-hidden="true" />
                <span>Vacate Chair</span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="waiter-mobile-payment-btn"
                disabled={!tableOrdersSuccess || !allTableOrdersServed || isBusy || isOffline}
                onClick={() => onOpenPayment()}
                className={`flex-[1.4] inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl px-3.5 py-3 text-xs sm:text-sm font-extrabold transition cursor-pointer whitespace-nowrap ${
                  allTableOrdersServed && !isBusy && !isOffline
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
                <span>Payment</span>
              </button>
            )}
          </div>
        </div>
      </footer>
    </section>
  );
}
