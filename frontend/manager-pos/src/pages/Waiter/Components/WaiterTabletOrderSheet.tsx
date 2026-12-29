import { useEffect, useState } from "react";
import { Armchair, ArrowLeft, Banknote, BellRing, CreditCard, Smartphone, Users, Wallet } from "lucide-react";

import { StaffChairSplitStatusCard } from "../../../components/Dashboard/StaffChairSplitStatusCard";

import {
  FLOOR_STATE_META,
  formatWaiterFloorChairLabel,
  getOrderSourceMeta,
} from "../Config/WaiterTabletFloorStatusConfig";
import {
  WAITER_ICON_SIZES,
  WAITER_THEME,
} from "../Config/WaiterTabletThemeConfig";
import { useWaiterTabletOrderSheet } from "../Hooks/useWaiterTabletOrderSheet";
import { getCustomerBillCallMeta } from "../Services/WaiterTabletApiHelpers";
import type {
  PaymentSettlementMode,
  WaiterOrderSheetProps,
} from "../Types/waiterTablet.types";
import { WaiterMenuView } from "./WaiterTabletMenuView";
import { WaiterChairCancellationBanner } from "./WaiterOrderGroupList";
import { WaiterTabletOrderPipeline } from "./WaiterTabletOrderPipeline";
import { WaiterTabletPaymentPanel } from "./WaiterTabletPaymentPanel";

export type { PaymentSettlementMode, WaiterOrderSheetProps };

export function WaiterOrderSheet({
  table,
  liveTables = [],
  occupiedChairs = 0,
  activeCall = null,
  chairCancellations = [],
  hasUnvacatedCancel = false,
  onDismissCancellation,
  onClose,
  onVacateTable,
  onAttendCall,
  autoOpenPaymentMode = null,
  onAutoOpenPaymentHandled,
  onOrderSuccess,
  onOrderError,
}: WaiterOrderSheetProps) {
  const state = useWaiterTabletOrderSheet({
    table,
    liveTables,
    activeCall,
    onClose,
    onVacateTable,
    onOrderSuccess,
  });

  const {
    allTableOrdersServed,
    openCompleteTablePayment,
    tableOrdersQuery,
  } = state;

  const tableKey = table?.tableCode ?? null;
  const noticeIdsKey = chairCancellations.map((c) => c.orderId).join("|");

  // Waiter reads the chair cancellation notice once: auto-clear after viewing for 8s.
  useEffect(() => {
    if (!tableKey || chairCancellations.length === 0 || !onDismissCancellation) {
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
  }, [tableKey, noticeIdsKey, onDismissCancellation]);

  const handleCloseAfterReading = () => {
    if (onDismissCancellation && chairCancellations.length > 0) {
      for (const notice of chairCancellations) {
        onDismissCancellation(notice.orderId);
      }
    }
    onClose();
  };

  useEffect(() => {
    if (!autoOpenPaymentMode || !table || !tableOrdersQuery.isSuccess) return;
    if (allTableOrdersServed) {
      openCompleteTablePayment(
        autoOpenPaymentMode === "OPEN" ? undefined : autoOpenPaymentMode,
      );
    }
    onAutoOpenPaymentHandled?.();
  }, [
    allTableOrdersServed,
    autoOpenPaymentMode,
    onAutoOpenPaymentHandled,
    openCompleteTablePayment,
    table,
    tableOrdersQuery.isSuccess,
  ]);

  const [showPaidSplitPanel, setShowPaidSplitPanel] = useState(false);

  const tableCodeKey = table?.tableCode ?? "";
  useEffect(() => {
    setShowPaidSplitPanel(false);
  }, [tableCodeKey]);

  const isSplitCashCall = Boolean(
    activeCall?.message && /\bSplit\s+Share\b/i.test(activeCall.message),
  );

  if (!table) {
    return null;
  }

  const hasCookingOrders = state.tableKitchenTickets.some(
    (ticket) =>
      ticket.kitchenStatus === "QUEUED" || ticket.kitchenStatus === "PREPARING",
  );
  const hasReadyOrders = state.tableKitchenTickets.some(
    (ticket) => ticket.kitchenStatus === "READY",
  );
  const sheetFloorState = hasCookingOrders
    ? "COOKING"
    : hasReadyOrders
      ? "READY"
      : table.floorState;
  const stateMeta = FLOOR_STATE_META[sheetFloorState];
  const sourceMeta = getOrderSourceMeta(
    state.existingOrder?.orderSource ?? table.orderSource,
  );
  const isBusy =
    state.serveItemMutation.isPending ||
    state.serveAllMutation.isPending ||
    state.recordPaymentMutation.isPending;
  const isPaid =
    table.floorState !== "FREE" &&
    ((state.tableOrdersQuery.isSuccess &&
      state.outstandingOrders.length === 0 &&
      ((state.tableOrdersQuery.data?.length ?? 0) > 0 ||
        state.resolvedPaymentStatus === "PAID" ||
        occupiedChairs > 0)) ||
      table.floorState === "VACATE_PENDING");
  const parsedCash = Number(state.cashTendered) || 0;
  const cashChange = Math.max(0, parsedCash - state.paymentTotal);
  const cashShort = Math.max(0, state.paymentTotal - parsedCash);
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
  const displayOrderNumber =
    state.chairBillOrderNumbers.length > 1
      ? `Single Bill (${state.chairBillOrderNumbers.length} orders)`
      : state.chairBillOrderNumbers[0] ?? null;

  const shouldShowExistingLines =
    state.chairBillLines.length > 0 &&
    state.tableKitchenTickets.length === 0 &&
    state.resolvedKitchenStatus !== "SERVED" &&
    (state.kitchenTicketsQuery.isSuccess || state.kitchenTicketsQuery.isError);

  const renderLineKitchenBadge = () => {
    switch (state.resolvedKitchenStatus) {
      case "QUEUED":
        return (
          <span className="px-2.5 py-1 rounded-lg bg-[#FFFDF9] dark:bg-[#251D17] text-[#78695B] border border-[#E6DEC8] dark:border-[#43352A] text-[11px] font-bold">
            Queued in Kitchen
          </span>
        );
      case "PREPARING":
        return (
          <span className="px-2.5 py-1 rounded-lg bg-[#FEF6E7] text-[#B56E18] border border-[#F3D9A4] text-[11px] font-bold">
            Cooking
          </span>
        );
      case "READY":
        return (
          <span className="px-2.5 py-1 rounded-lg bg-[#EEF7F0] text-[#2A7B46] border border-[#CBE3D1] text-[11px] font-bold">
            Ready
          </span>
        );
      case "SERVED":
        return (
          <span className="px-2.5 py-1 rounded-lg bg-[#EEF7F0] text-[#2A7B46] border border-[#CBE3D1] text-[11px] font-bold">
            Served ✓
          </span>
        );
      default:
        return null;
    }
  };

  return (
    <section
      data-testid="waiter-order-sheet"
      aria-label={`Chair workspace for ${table.tableCode}`}
      className="min-w-0 min-[761px]:flex-1 min-[761px]:min-h-0 min-[761px]:flex min-[761px]:flex-col"
    >
      {/* 2-Column 50% / 50% Split Workspace: Left 50% Chair Order | Right 50% Menu Items, Cart, or Payment */}
      <div className="grid grid-cols-1 min-[761px]:grid-cols-12 min-[761px]:grid-rows-[minmax(0,1fr)] gap-3.5 lg:gap-5 items-start min-[761px]:items-stretch min-[761px]:flex-1 min-[761px]:min-h-0">
        {/* LEFT COLUMN — Sticky / Fixed 50% Order Details */}
        <div className="min-[761px]:col-span-6 min-[761px]:sticky min-[761px]:top-0 bg-[#FFFDF9] dark:bg-[#251D17] text-[#2B1F17] dark:text-[#F5EEE0] rounded-2xl border border-[#E6DEC8] dark:border-[#43352A] overflow-hidden flex flex-col min-[761px]:h-full min-[761px]:min-h-0 shadow-xs">
          {/* Pinned Chair Header (single non-wrapping row so status badge stays aligned on top) */}
          <div className="shrink-0 px-3 lg:px-4 py-3 bg-[#FAF3E6]/70 dark:bg-[#2E241C]/70 border-b border-[#E6DEC8] dark:border-[#43352A] flex flex-nowrap items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <button
                type="button"
                onClick={handleCloseAfterReading}
                aria-label="Close table order sheet"
                className="w-9 h-9 lg:w-10 lg:h-10 rounded-xl bg-[#FFFDF9] dark:bg-[#251D17] hover:bg-[#F5ECE4] dark:hover:bg-[#382A20] text-[#2B1F17] dark:text-[#F5EEE0] border border-[#E6DEC8] dark:border-[#43352A] inline-flex items-center justify-center transition shrink-0 cursor-pointer shadow-2xs"
              >
                <ArrowLeft size={18} strokeWidth={2.2} aria-hidden="true" />
              </button>

              <span
                className={`w-9 h-9 lg:w-11 lg:h-11 rounded-xl border flex items-center justify-center shrink-0 ${
                  activeCall
                    ? "bg-[#FEF6E7] border-[#D97706] text-[#B45309]"
                    : stateMeta.tabletopClass
                }`}
              >
                <Armchair size={20} strokeWidth={2} aria-hidden="true" />
              </span>

              <div className="min-w-0 flex-1">
                <h2 className="text-sm lg:text-base xl:text-lg 2xl:text-xl font-extrabold tracking-tight text-[#2B1F17] dark:text-[#F5EEE0] leading-tight truncate">
                  {formatWaiterFloorChairLabel(table.tableCode)}
                </h2>
                {(displayOrderNumber || sourceMeta) && (
                  <p className="text-[10.5px] lg:text-xs xl:text-[13px] font-mono text-[#78695B] dark:text-[#BFAEA0] leading-tight truncate">
                    {[
                      displayOrderNumber
                        ? state.chairBillOrderNumbers.length > 1
                          ? displayOrderNumber
                          : `#${displayOrderNumber}`
                        : null,
                      sourceMeta?.label ?? null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
              </div>
            </div>

            <span
              className={`inline-flex items-center gap-1.5 px-2 lg:px-2.5 xl:px-3 py-1 rounded-full border text-[10px] lg:text-[11px] xl:text-xs font-bold leading-none shrink-0 whitespace-nowrap ${stateMeta.badgeClass}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${stateMeta.dotClass}`} />
              {stateMeta.label}
            </span>
          </div>

          <div className="flex flex-col flex-1 min-h-0">
            <WaiterChairCancellationBanner
              cancellations={chairCancellations}
              onDismiss={onDismissCancellation}
              variant="tablet"
            />
            {activeCall && (
              <section
                data-testid="waiter-tablet-customer-waiting-banner"
                aria-label={
                  isCustomerCashCall
                    ? "Active bill settlement request"
                    : "Active customer assistance call"
                }
                className={`shrink-0 mx-4 sm:mx-5 mt-3.5 p-3.5 rounded-2xl border flex flex-col gap-2.5 min-w-0 overflow-hidden ${
                  billCallMeta.innerBoxClass
                }`}
              >
                <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-2.5 min-w-0">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <div
                      className={`w-[34px] h-[34px] rounded-xl text-[#FFFDF9] flex items-center justify-center shrink-0 ${
                        billCallMeta.accentBgClass
                      }`}
                    >
                      <BillCallIcon size={17} className="w-[17px] h-[17px]" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 flex-wrap min-w-0">
                        <p
                          className={`text-xs font-extrabold break-words [overflow-wrap:anywhere] min-w-0 ${
                            billCallMeta.titleTextClass
                          }`}
                        >
                          {billCallMeta.orderBannerTitle}
                        </p>
                        <span className="text-[11px] font-mono text-[#78695B] whitespace-nowrap shrink-0">
                          {displayOrderNumber ? `#${displayOrderNumber} • ` : ""}
                          {activeCall.timestamp}
                        </span>
                      </div>
                      <p className="text-xs text-[#2B1F17] font-semibold mt-0.5 break-words [overflow-wrap:anywhere]">
                        {activeCall.message}
                      </p>
                      <p className={`text-[11px] font-bold mt-1 ${billCallMeta.titleTextClass}`}>
                        Customer is waiting for your response / payment option
                      </p>
                    </div>
                  </div>
                  {onAttendCall && (
                    <button
                      type="button"
                      onClick={() => onAttendCall(activeCall.id)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-extrabold shrink-0 cursor-pointer transition whitespace-nowrap ${
                        billCallMeta.outlineBtnClass
                      }`}
                    >
                      Attend Call
                    </button>
                  )}
                </div>
              </section>
            )}

            {showPaidSplitPanel && (
              <div className="mx-4 sm:mx-5 mt-3.5">
                <StaffChairSplitStatusCard
                  chairCode={table.tableCode}
                  allowWriteOff={false}
                  variant="tablet"
                />
              </div>
            )}

            <WaiterTabletOrderPipeline
              isOccupied={state.isOccupied}
              isLoading={
                state.isOnline &&
                (state.orderDetailQuery.isPending || state.tableOrdersQuery.isPending)
              }
              isError={
                state.isOnline &&
                state.orderDetailQuery.isError &&
                state.tableOrdersQuery.isError
              }
              error={state.orderDetailQuery.error}
              groupedKitchenOrders={state.groupedKitchenOrders}
              existingLines={state.chairBillLines}
              shouldShowExistingLines={shouldShowExistingLines}
              isBusy={isBusy || !state.isOnline}
              servingVariable={state.serveItemMutation.variables}
              servingAllOrderNumber={state.serveAllMutation.variables?.orderNumber}
              isServingItem={state.serveItemMutation.isPending}
              isServingAll={state.serveAllMutation.isPending}
              onServeItem={(ticketId, itemId) =>
                state.serveItemMutation.mutate({ ticketId, itemId })
              }
              onServeAll={(orderNumber, items) =>
                state.serveAllMutation.mutate({ orderNumber, items })
              }
              renderLineKitchenBadge={renderLineKitchenBadge}
            />
          </div>

          {(state.submitError ||
            state.isOccupied ||
            ((isPaid ||
              table.floorState === "VACATE_PENDING" ||
              hasUnvacatedCancel ||
              chairCancellations.length > 0) &&
              Boolean(onVacateTable))) && (
            <footer className="shrink-0 border-t border-[#E6DEC8] dark:border-[#43352A] bg-[#FAF3E6] dark:bg-[#2E241C] px-3 sm:px-4 lg:px-5 pt-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))] space-y-2.5">
              {state.submitError && (
                <p
                  role="alert"
                  data-testid="waiter-order-error"
                  className={WAITER_THEME.errorBanner}
                >
                  {state.submitError}
                </p>
              )}

              <div className="flex items-center gap-2 lg:gap-2.5">
                {state.isOccupied ? (
                  <button
                    type="button"
                    data-testid="waiter-bottom-order-payment-btn"
                    disabled={
                      !state.isOnline ||
                      !state.tableOrdersQuery.isSuccess ||
                      !state.allTableOrdersServed ||
                      isBusy
                    }
                    onClick={() =>
                      state.openCompleteTablePayment(
                        isCustomerCashCall && billCallMeta.requestedMode
                          ? billCallMeta.requestedMode
                          : undefined,
                      )
                    }
                    className={`w-full min-w-0 min-h-[40px] lg:min-h-[46px] xl:min-h-[48px] 2xl:min-h-[52px] px-3 lg:px-4 py-2 lg:py-2.5 rounded-xl text-xs lg:text-sm xl:text-[15px] 2xl:text-base font-extrabold inline-flex items-center justify-center gap-1.5 transition whitespace-nowrap ${
                      state.isOnline && state.allTableOrdersServed && !isBusy
                        ? `${isCustomerCashCall ? billCallMeta.buttonClass : WAITER_THEME.successBtn} cursor-pointer shadow-sm`
                        : isCustomerCashCall
                          ? `cursor-not-allowed border ${billCallMeta.pillClass}`
                          : "cursor-not-allowed border border-[#D7CBB5] bg-[#E6DEC8] text-[#78695B] dark:border-[#43352A] dark:bg-[#382A20] dark:text-[#9E8E7E]"
                    }`}
                  >
                    {isCustomerCashCall ? (
                      <BillCallIcon size={WAITER_ICON_SIZES.md} className="shrink-0" aria-hidden="true" />
                    ) : (
                      <Wallet size={WAITER_ICON_SIZES.md} className="shrink-0" aria-hidden="true" />
                    )}
                    <span>Payment</span>
                  </button>
                ) : (
                  (isPaid ||
                    table.floorState === "VACATE_PENDING" ||
                    hasUnvacatedCancel ||
                    chairCancellations.length > 0) &&
                  onVacateTable && (
                    <div className="flex w-full items-center gap-2">
                      <button
                        type="button"
                        data-testid="waiter-view-split-status-btn"
                        onClick={() => setShowPaidSplitPanel((prev) => !prev)}
                        className="shrink-0 min-h-[40px] lg:min-h-[46px] xl:min-h-[48px] 2xl:min-h-[52px] px-3 py-2 rounded-xl border border-[#DFCBB3] bg-[#FAF3E6] hover:bg-[#F5ECE4] text-[#8A5634] text-xs lg:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <Users size={15} aria-hidden="true" />
                        <span>{showPaidSplitPanel ? "Hide Split" : "Split Status"}</span>
                      </button>
                      <button
                        type="button"
                        data-testid="waiter-vacate-table-btn"
                        disabled={!state.isOnline || isBusy}
                        onClick={() => onVacateTable(table.tableCode)}
                        className={`flex-1 min-w-0 min-h-[40px] lg:min-h-[46px] xl:min-h-[48px] 2xl:min-h-[52px] py-2 lg:py-2.5 px-3 lg:px-4 rounded-xl font-extrabold text-xs lg:text-sm xl:text-[15px] 2xl:text-base transition cursor-pointer shrink-0 ${WAITER_THEME.successBtn} shadow-sm whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed`}
                      >
                        Vacate Chair
                      </button>
                    </div>
                  )
                )}
              </div>
            </footer>
          )}
        </div>

        {/* RIGHT COLUMN — 50% Menu Items Screen, KOT Cart Screen, OR Payment Screen */}
        <div className="min-[761px]:col-span-6 min-w-0 min-[761px]:h-full min-[761px]:min-h-0 flex flex-col">
          {state.showPaymentModal && state.paymentOrders.length > 0 ? (
            <div className="min-[761px]:flex-1 min-[761px]:min-h-0 flex flex-col overflow-hidden">
              <WaiterTabletPaymentPanel
                tableCode={table.tableCode}
                paymentOrders={state.paymentOrders}
                paymentTotal={state.paymentTotal}
                paymentSubtotal={state.paymentSubtotal}
                paymentDiscountTotal={state.paymentDiscountTotal}
                paymentTaxTotal={state.paymentTaxTotal}
                paymentPaidTotal={state.paymentPaidTotal}
                hasOutstandingOrders={state.outstandingOrders.length > 0}
                isCustomerCashRequested={isCustomerCashCall}
                isSplitCashRequested={isSplitCashCall}
                customerRequestedMode={
                  isCustomerCashCall ? billCallMeta.requestedMode : null
                }
                paymentMode={state.paymentMode}
                onPaymentModeChange={(mode) => {
                  state.setPaymentMode(mode);
                  state.setPaymentError(null);
                }}
                paymentRef={state.paymentRef}
                onPaymentRefChange={state.setPaymentRef}
                cardDetails={state.cardDetails}
                onCardDetailsChange={(next) => {
                  state.setCardDetails(next);
                  state.setPaymentError(null);
                }}
                cashTendered={state.cashTendered}
                onCashTenderedChange={state.setCashTendered}
                cashShort={cashShort}
                cashChange={cashChange}
                upiQrUri={state.liveUpiUri}
                paymentError={state.paymentError}
                isSubmitting={state.recordPaymentMutation.isPending}
                canConfirm={
                  state.isOnline &&
                  state.paymentOrders.length > 0 &&
                  !state.paymentOrders.some((order) => !state.orderIsServed(order))
                }
                onBack={() => {
                  state.setShowPaymentModal(false);
                  state.setPaymentOrderIds([]);
                  state.setPaymentError(null);
                }}
                onConfirm={() => state.recordPaymentMutation.mutate()}
              />
            </div>
          ) : (
            <div className="rounded-2xl border border-[#E6DEC8] bg-[#FFFDF9] dark:border-[#43352A] dark:bg-[#251D17] md:flex-1 md:min-h-0 flex flex-col overflow-hidden shadow-xs">
              <WaiterMenuView
                embedded
                tables={liveTables.length > 0 ? liveTables : [table]}
                initialTableCode={table.tableCode}
                onBackToFloor={onClose}
                onOrderSuccess={(msg) => onOrderSuccess?.(msg)}
                onOrderError={(msg) => onOrderError?.(msg)}
              />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export default WaiterOrderSheet;
