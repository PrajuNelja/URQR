import { useEffect } from "react";
import { Armchair, ArrowLeft, Banknote, BellRing, CheckCheck, CreditCard, Smartphone, Wallet } from "lucide-react";

import { formatInr } from "../../Table_Management/Types/Orders";
import {
  FLOOR_STATE_META,
  formatWaiterFloorChairLabel,
  getOrderSourceMeta,
} from "../Config/WaiterTabletFloorStatusConfig";
import {
  WAITER_BUTTON_SIZES,
  WAITER_ICON_SIZES,
  WAITER_THEME,
  WAITER_TYPOGRAPHY,
} from "../Config/WaiterTabletThemeConfig";
import { useWaiterTabletOrderSheet } from "../Hooks/useWaiterTabletOrderSheet";
import { getCustomerBillCallMeta } from "../Services/WaiterTabletApiHelpers";
import type {
  PaymentSettlementMode,
  WaiterOrderSheetProps,
} from "../Types/waiterTablet.types";
import { WaiterMenuView } from "./WaiterTabletMenuView";
import { WaiterTabletOrderPipeline } from "./WaiterTabletOrderPipeline";
import { WaiterTabletPaymentPanel } from "./WaiterTabletPaymentPanel";

export type { PaymentSettlementMode, WaiterOrderSheetProps };

export function WaiterOrderSheet({
  table,
  liveTables = [],
  occupiedChairs = 0,
  activeCall = null,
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
    state.tableOrdersQuery.isSuccess &&
    (state.tableOrdersQuery.data?.length ?? 0) > 0 &&
    state.outstandingOrders.length === 0;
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
  const displayGrandTotal = state.chairBillGrandTotal;
  const displayItemCount = state.chairBillItemCount;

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
      className="min-w-0 md:flex-1 md:min-h-0 md:flex md:flex-col"
    >
      {/* 2-Column Split Workspace: Left (Chair Header + Orders + Bill) | Right (Menu Items / Payment) */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 sm:gap-5 items-start md:items-stretch md:flex-1 md:min-h-0">
        {/* LEFT COLUMN */}
        <div className="md:col-span-5 bg-[#FFFDF9] dark:bg-[#251D17] text-[#2B1F17] dark:text-[#F5EEE0] rounded-2xl border border-[#E6DEC8] dark:border-[#43352A] overflow-hidden flex flex-col md:h-full shadow-xs">
          {/* Pinned Chair Header (scoped to Orders column) */}
          <div className="shrink-0 px-4 py-3 bg-[#FAF3E6]/70 dark:bg-[#2E241C]/70 border-b border-[#E6DEC8] dark:border-[#43352A] flex flex-wrap items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={onClose}
                aria-label="Close table order sheet"
                className="px-3 py-1.5 rounded-xl bg-[#FFFDF9] dark:bg-[#251D17] hover:bg-[#F5ECE4] dark:hover:bg-[#382A20] text-[#2B1F17] dark:text-[#F5EEE0] border border-[#E6DEC8] dark:border-[#43352A] text-xs font-bold inline-flex items-center gap-1.5 transition shrink-0 cursor-pointer shadow-2xs"
              >
                <ArrowLeft size={15} className="w-[15px] h-[15px]" aria-hidden="true" />
                <span>Floor</span>
              </button>

              <span
                className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                  activeCall
                    ? "bg-[#FEF6E7] border-[#D97706] text-[#B45309]"
                    : stateMeta.tabletopClass
                }`}
              >
                <Armchair size={18} aria-hidden="true" />
              </span>

              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-[#2B1F17] dark:text-[#F5EEE0] leading-tight truncate">
                  {formatWaiterFloorChairLabel(table.tableCode)}
                </h2>
                {displayOrderNumber && (
                  <p className="text-[11px] font-mono text-[#78695B] dark:text-[#BFAEA0] leading-tight truncate">
                    {state.chairBillOrderNumbers.length > 1
                      ? displayOrderNumber
                      : `#${displayOrderNumber}`}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
              {sourceMeta && (
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-mono font-bold uppercase ${sourceMeta.badgeClass}`}
                >
                  {sourceMeta.label}
                </span>
              )}
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold leading-none ${stateMeta.badgeClass}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${stateMeta.dotClass}`} />
                {stateMeta.label}
              </span>
            </div>
          </div>

          <div className="flex flex-col md:flex-1 md:min-h-0">
            {activeCall && (
              <section
                data-testid="waiter-tablet-customer-waiting-banner"
                aria-label={
                  isCustomerCashCall
                    ? "Active bill settlement request"
                    : "Active customer assistance call"
                }
                className={`shrink-0 mx-4 sm:mx-5 mt-3.5 p-3.5 rounded-2xl border flex flex-col gap-2.5 ${
                  billCallMeta.innerBoxClass
                }`}
              >
                <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <div
                      className={`w-[34px] h-[34px] rounded-xl text-[#FFFDF9] flex items-center justify-center shrink-0 ${
                        billCallMeta.accentBgClass
                      }`}
                    >
                      <BillCallIcon size={17} className="w-[17px] h-[17px]" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <p
                          className={`text-xs font-extrabold ${
                            billCallMeta.titleTextClass
                          }`}
                        >
                          {billCallMeta.orderBannerTitle}
                        </p>
                        <span className="text-[11px] font-mono text-[#78695B] whitespace-nowrap">
                          {displayOrderNumber ? `#${displayOrderNumber} • ` : ""}
                          {activeCall.timestamp}
                        </span>
                      </div>
                      <p className="text-xs text-[#2B1F17] font-semibold mt-0.5 break-words">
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
                {isCustomerCashCall &&
                  state.allTableOrdersServed &&
                  state.tableOrdersQuery.isSuccess && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#F3D9A4]/70">
                      <span className="text-[11px] font-bold text-[#7C4A0B]">
                        Open Payment Option:
                      </span>
                      {(["CASH", "UPI", "CARD"] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          data-testid={`waiter-tablet-quick-mode-${mode}`}
                          onClick={() => state.openCompleteTablePayment(mode)}
                          className="px-3 py-1 rounded-lg border border-[#F3D9A4] bg-[#FFFDF9] hover:bg-[#FAF3E6] text-[11px] font-extrabold text-[#92400E] cursor-pointer transition"
                        >
                          {mode === "UPI" ? "UPI QR" : mode === "CARD" ? "Card" : "Cash"}
                        </button>
                      ))}
                    </div>
                  )}
              </section>
            )}

            <WaiterTabletOrderPipeline
              isOccupied={state.isOccupied}
              isLoading={
                state.orderDetailQuery.isPending || state.tableOrdersQuery.isPending
              }
              isError={
                state.orderDetailQuery.isError && state.tableOrdersQuery.isError
              }
              error={state.orderDetailQuery.error}
              groupedKitchenOrders={state.groupedKitchenOrders}
              existingLines={state.chairBillLines}
              shouldShowExistingLines={shouldShowExistingLines}
              isBusy={isBusy}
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

          <footer className="shrink-0 border-t border-[#E6DEC8] dark:border-[#43352A] bg-[#FAF3E6] dark:bg-[#2E241C] px-[16px] sm:px-5 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] space-y-2.5">
            {/* Sticky Single Chair Bill Summary Box */}
            <div
              data-testid="waiter-chair-bill-summary"
              className={`p-3.5 flex flex-wrap items-center justify-between gap-2.5 ${WAITER_THEME.summaryDarkBox}`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] font-mono text-[#D7CBB5]">
                    {state.isOccupied
                      ? state.chairBillOrderNumbers.length > 1
                        ? `Single Chair Bill • ${state.chairBillOrderNumbers.length} orders • ${displayItemCount} item(s)`
                        : `${displayOrderNumber ? `#${displayOrderNumber}` : "Active"} • ${displayItemCount} item(s)`
                      : "No Active Order"}
                  </span>
                  {state.isOccupied && state.chairBillPaymentStatus && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                        isPaid
                          ? "bg-[#EEF7F0] text-[#2A7B46]"
                          : "bg-[#FEF6E7] text-[#B56E18]"
                      }`}
                    >
                      {state.chairBillPaymentStatus}
                    </span>
                  )}
                </div>
                <div className="flex items-baseline gap-2 mt-1 flex-wrap">
                  <span className={WAITER_TYPOGRAPHY.priceLg}>
                    {formatInr(state.isOccupied ? displayGrandTotal : 0)}
                  </span>
                  {state.isOccupied &&
                    state.chairBillSubtotal !== undefined &&
                    state.chairBillTaxTotal !== undefined && (
                      <span className="text-[11px] font-mono text-[#D7CBB5] tabular-nums">
                        (Sub {formatInr(state.chairBillSubtotal)}
                        {state.chairBillDiscountTotal > 0
                          ? ` − Disc ${formatInr(state.chairBillDiscountTotal)}`
                          : ""}
                        {" + "}Tax {formatInr(state.chairBillTaxTotal)}
                        {state.chairBillPaidTotal > 0
                          ? ` − Paid ${formatInr(state.chairBillPaidTotal)}`
                          : ""}
                        )
                      </span>
                    )}
                </div>
              </div>

              {state.allTableOrdersServed && (
                <div
                  data-testid="waiter-order-delivery-state"
                  aria-live="polite"
                  className="px-3 py-2 rounded-xl bg-[#4A3B31] text-[#D7CBB5] text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <CheckCheck size={15} className="w-[15px] h-[15px]" aria-hidden="true" />
                  <span>
                    All {state.outstandingOrders.length} order(s) ready for payment
                  </span>
                </div>
              )}
            </div>
            {state.submitError && (
              <p
                role="alert"
                data-testid="waiter-order-error"
                className={WAITER_THEME.errorBanner}
              >
                {state.submitError}
              </p>
            )}

            {state.isOccupied ? (
              <button
                type="button"
                data-testid="waiter-bottom-order-payment-btn"
                disabled={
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
                className={`${WAITER_BUTTON_SIZES.primaryFull} ${
                  state.allTableOrdersServed && !isBusy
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
                  {state.allTableOrdersServed
                    ? isCustomerCashCall
                      ? billCallMeta.bottomBtnLabel
                      : "Payment"
                    : isCustomerCashCall
                      ? billCallMeta.pendingServeLabel
                      : "Payment Pending"}
                </span>
              </button>
            ) : (
              (isPaid ||
                occupiedChairs > 0 ||
                table.floorState === "VACATE_PENDING") &&
              onVacateTable && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    data-testid="waiter-vacate-table-btn"
                    onClick={() => onVacateTable(table.tableCode)}
                    className={`py-2.5 px-[16px] rounded-xl font-extrabold text-xs sm:text-sm transition cursor-pointer shrink-0 ${WAITER_THEME.successBtn} shadow-sm`}
                  >
                    Vacate Chair
                  </button>
                </div>
              )
            )}
          </footer>
        </div>

        {/* RIGHT COLUMN: Default Add Items Screen OR Payment Methods Screen */}
        <div className="md:col-span-7 min-w-0 md:h-full md:min-h-0 flex flex-col">
          {state.showPaymentModal && state.paymentOrders.length > 0 ? (
            <div className="md:flex-1 md:min-h-0 md:overflow-y-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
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
