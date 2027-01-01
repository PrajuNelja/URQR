import { SeparateOrderPayment } from "./SeparateOrderPayment";
import { useEffect, useMemo } from "react";

import { useWaiterTabletOrderSheet } from "../Hooks/useWaiterTabletOrderSheet";
import { getCustomerBillCallMeta } from "../Services/WaiterTabletApiHelpers";
import type {
  CustomerCallItem,
  LiveTableStatusDto,
  PaymentSettlementMode,
  WaiterChairCancellationNotice,
} from "../Types/waiterMobile.types";
import { WaiterMobileOrderDetails } from "./WaiterMobileOrderDetails";
import { WaiterMobilePaymentView } from "./WaiterMobilePaymentView";

export interface WaiterMobileOrderWorkspaceProps {
  chairCode: string;
  chair: LiveTableStatusDto | null;
  liveTables: LiveTableStatusDto[];
  activeCall: CustomerCallItem | null;
  chairCancellations?: WaiterChairCancellationNotice[];
  hasUnvacatedCancel?: boolean;
  onDismissCancellation?: (orderId: string) => void;
  activeSubView: "order" | "payment";
  autoOpenPaymentMode?: PaymentSettlementMode | "OPEN" | null;
  onAutoOpenPaymentHandled?: () => void;
  onBackToFloor: () => void;
  onSelectGroupChair?: (chairCode: string) => void;
  onTransferComplete?: (targetChairCode: string) => void;
  onAddItems: () => void;
  onOpenPaymentScreen: () => void;
  onBackToOrderDetails: () => void;
  onVacateChair?: (chairCode: string) => void;
  onAttendCall: (callId: string) => void;
  onOrderSuccess: (message: string) => void;
}

function buildFallbackChair(chairCode: string): LiveTableStatusDto {
  return {
    tableId: chairCode,
    tableCode: chairCode,
    chairCode,
    tableLabel: chairCode,
    active: true,
    floorState: "FREE",
    orderId: null,
    orderNumber: null,
    orderStatus: null,
    orderSource: null,
    kitchenStatus: null,
    paymentStatus: null,
    itemCount: 0,
    grandTotal: 0,
    paidAmount: 0,
    balanceDue: 0,
    customerName: null,
    createdAt: null,
    updatedAt: null,
    items: [],
  };
}

export function WaiterMobileOrderWorkspace({
  chairCode,
  chair,
  liveTables,
  activeCall,
  chairCancellations = [],
  hasUnvacatedCancel = false,
  onDismissCancellation,
  activeSubView,
  autoOpenPaymentMode = null,
  onAutoOpenPaymentHandled,
  onBackToFloor,
  onSelectGroupChair,
  onTransferComplete,
  onAddItems,
  onOpenPaymentScreen,
  onBackToOrderDetails,
  onVacateChair,
  onAttendCall,
  onOrderSuccess,
}: WaiterMobileOrderWorkspaceProps) {
  const resolvedChair = useMemo(
    () => chair ?? buildFallbackChair(chairCode),
    [chair, chairCode],
  );

  const state = useWaiterTabletOrderSheet({
    table: resolvedChair,
    liveTables,
    activeCall,
    onClose: onBackToFloor,
    onPaymentSettled: onBackToOrderDetails,
    onVacateTable: onVacateChair,
    onOrderSuccess,
  });
  const billCallMeta = getCustomerBillCallMeta(activeCall);
  const isCustomerCashCall = billCallMeta.isBillSettlement;

  const {
    allTableOrdersServed,
    openCompleteTablePayment,
    tableOrdersQuery,
  } = state;

  useEffect(() => {
    if (!autoOpenPaymentMode || activeSubView !== "order" || !tableOrdersQuery.isSuccess) {
      return;
    }
    if (allTableOrdersServed) {
      openCompleteTablePayment(
        autoOpenPaymentMode === "OPEN" ? undefined : autoOpenPaymentMode,
      );
      onOpenPaymentScreen();
    }
    onAutoOpenPaymentHandled?.();
  }, [
    activeSubView,
    allTableOrdersServed,
    autoOpenPaymentMode,
    onAutoOpenPaymentHandled,
    onOpenPaymentScreen,
    openCompleteTablePayment,
    tableOrdersQuery.isSuccess,
  ]);

  const isBusy =
    state.serveItemMutation.isPending ||
    state.serveAllMutation.isPending ||
    state.recordPaymentMutation.isPending;

  const isPaid =
    resolvedChair.floorState !== "FREE" &&
    state.tableOrdersQuery.isSuccess &&
    (state.tableOrdersQuery.data?.length ?? 0) > 0 &&
    state.outstandingOrders.length === 0;

  const parsedCash = Number(state.cashTendered) || 0;
  const cashChange = Math.max(0, parsedCash - state.paymentTotal);
  const cashShort = Math.max(0, state.paymentTotal - parsedCash);

  const displayOrderNumber =
    state.chairBillOrderNumbers.length > 1
      ? `Single Bill (${state.chairBillOrderNumbers.length} orders)`
      : state.chairBillOrderNumbers[0] ?? resolvedChair.orderNumber ?? null;

  const displayGrandTotal = state.chairBillGrandTotal;
  const displaySubtotal = state.chairBillSubtotal;
  const displayTax = state.chairBillTaxTotal;
  const displayLines = state.chairBillLines;

  const shouldShowExistingLines =
    displayLines.length > 0 &&
    state.tableKitchenTickets.length === 0 &&
    state.resolvedKitchenStatus !== "SERVED" &&
    (state.kitchenTicketsQuery.isSuccess || state.kitchenTicketsQuery.isError);

  if (activeSubView === "payment") {
    return (
      <WaiterMobilePaymentView
        chairCode={resolvedChair.tableCode}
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
        onCashTenderedChange={(val) => {
          state.setCashTendered(val);
          state.setPaymentError(null);
        }}
        cashShort={cashShort}
        cashChange={cashChange}
        upiQrUri={state.liveUpiUri}
        paymentError={state.paymentError}
        isSubmitting={state.recordPaymentMutation.isPending}
        canConfirm={
          state.isOnline &&
          state.paymentOrders.length > 0 &&
          state.paymentTotal > 0 &&
          !(state.paymentMode === "CASH" && (!state.cashTendered || cashShort > 0))
        }
        onBackToOrder={() => {
          state.setShowPaymentModal(false);
          state.setPaymentOrderIds([]);
          state.setPaymentError(null);
          onBackToOrderDetails();
        }}
        onConfirm={() => state.recordPaymentMutation.mutate()}
      />
    );
  }

  return (
    <WaiterMobileOrderDetails
      chair={resolvedChair}
      separatePayment={state.isOnline && state.allTableOrdersServed && !isBusy && (
        <SeparateOrderPayment
          orders={state.outstandingOrders}
          onSelect={(id) => {
            state.openCompleteTablePayment(undefined, id);
            onOpenPaymentScreen();
          }}
        />
      )}
      assignedChairs={liveTables}
      onSelectGroupChair={onSelectGroupChair}
      activeCall={activeCall}
      chairCancellations={chairCancellations}
      hasUnvacatedCancel={hasUnvacatedCancel}
      onDismissCancellation={onDismissCancellation}
      groupedKitchenOrders={state.groupedKitchenOrders}
      courseOrders={(state.tableOrdersQuery.data ?? []).map((order) => ({
        id: order.id,
        orderNumber: order.orderNumber,
        items: order.items,
        paymentStatus: order.paymentStatus,
      }))}
      heldItemIds={state.heldItemIds}
      existingLines={displayLines}
      shouldShowExistingLines={shouldShowExistingLines}
      isOccupied={state.isOccupied}
      isLoading={
        state.isOnline &&
        (state.orderDetailQuery.isPending || state.kitchenTicketsQuery.isPending)
      }
      isError={
        state.isOnline &&
        (state.orderDetailQuery.isError || state.kitchenTicketsQuery.isError)
      }
      error={state.orderDetailQuery.error ?? state.kitchenTicketsQuery.error}
      isPaid={isPaid}
      orderSource={
        state.existingOrder?.orderSource ??
        state.outstandingOrders[0]?.orderSource ??
        resolvedChair.orderSource
      }
      orderNumber={displayOrderNumber}
      resolvedKitchenStatus={state.resolvedKitchenStatus}
      resolvedPaymentStatus={state.chairBillPaymentStatus}
      displayGrandTotal={displayGrandTotal}
      subtotal={displaySubtotal}
      discountTotal={state.chairBillDiscountTotal}
      taxTotal={displayTax}
      paidTotal={state.chairBillPaidTotal}
      outstandingOrderCount={state.outstandingOrders.length}
      itemCountOverride={state.chairBillItemCount}
      allTableOrdersServed={state.isOnline && state.allTableOrdersServed}
      tableOrdersSuccess={state.isOnline && state.tableOrdersQuery.isSuccess}
      isBusy={isBusy}
      isOffline={!state.isOnline}
      servingVariable={state.serveItemMutation.variables}
      servingAllOrderNumber={state.serveAllMutation.variables?.orderNumber}
      isServingItem={state.serveItemMutation.isPending}
      isServingAll={state.serveAllMutation.isPending}
      submitError={state.submitError}
      onBackToFloor={onBackToFloor}
      onTransferComplete={onTransferComplete}
      onAddItems={onAddItems}
      onAttendCall={onAttendCall}
      onServeItem={(ticketId, itemId) =>
        state.serveItemMutation.mutate({ ticketId, itemId })
      }
      onServeAll={(orderNumber, items) =>
        state.serveAllMutation.mutate({ orderNumber, items })
      }
      onOpenPayment={(mode) => {
        state.openCompleteTablePayment(
          mode ??
            (isCustomerCashCall && billCallMeta.requestedMode
              ? billCallMeta.requestedMode
              : undefined),
        );
        onOpenPaymentScreen();
      }}
      onVacate={
        onVacateChair
          ? () => void onVacateChair(resolvedChair.tableCode)
          : undefined
      }
    />
  );
}
