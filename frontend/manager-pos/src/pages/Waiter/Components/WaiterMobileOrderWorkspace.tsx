import { useMemo } from "react";

import { useWaiterTabletOrderSheet } from "../Hooks/useWaiterTabletOrderSheet";
import type {
  CustomerCallItem,
  LiveTableStatusDto,
} from "../Types/waiterMobile.types";
import { WaiterMobileOrderDetails } from "./WaiterMobileOrderDetails";
import { WaiterMobilePaymentView } from "./WaiterMobilePaymentView";

export interface WaiterMobileOrderWorkspaceProps {
  chairCode: string;
  chair: LiveTableStatusDto | null;
  liveTables: LiveTableStatusDto[];
  activeCall: CustomerCallItem | null;
  activeSubView: "order" | "payment";
  onBackToFloor: () => void;
  onAddItems: () => void;
  onOpenPaymentScreen: () => void;
  onBackToOrderDetails: () => void;
  onVacateChair: (chairCode: string) => void;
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
  activeSubView,
  onBackToFloor,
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
    onVacateTable: onVacateChair,
    onOrderSuccess,
  });
  const isCustomerCashCall = activeCall?.requestType === "BILL_SETTLEMENT";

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

  const primaryOutstandingOrder = state.outstandingOrders[0];
  const displayOrderNumber =
    state.existingOrder?.orderNumber ??
    primaryOutstandingOrder?.orderNumber ??
    resolvedChair.orderNumber ??
    null;

  const outstandingGrandTotal = state.outstandingOrders.reduce(
    (sum, o) => sum + o.grandTotal,
    0,
  );
  const outstandingSubtotal = state.outstandingOrders.reduce(
    (sum, o) => sum + o.subtotal,
    0,
  );
  const outstandingTax = state.outstandingOrders.reduce(
    (sum, o) => sum + o.taxTotal,
    0,
  );

  const displayGrandTotal =
    state.existingOrder?.grandTotal ??
    (state.outstandingOrders.length > 0
      ? outstandingGrandTotal
      : resolvedChair.grandTotal);
  const displaySubtotal =
    state.existingOrder?.subtotal ??
    (state.outstandingOrders.length > 0 ? outstandingSubtotal : undefined);
  const displayTax =
    state.existingOrder?.taxTotal ??
    (state.outstandingOrders.length > 0 ? outstandingTax : undefined);

  const displayLines =
    state.existingLines.length > 0
      ? state.existingLines
      : (primaryOutstandingOrder?.items ?? []);

  const shouldShowExistingLines =
    displayLines.length > 0 &&
    state.currentOrderTickets.length === 0 &&
    state.resolvedKitchenStatus !== "SERVED" &&
    (state.kitchenTicketsQuery.isSuccess || state.kitchenTicketsQuery.isError);

  if (activeSubView === "payment") {
    return (
      <WaiterMobilePaymentView
        chairCode={resolvedChair.tableCode}
        paymentOrders={state.paymentOrders}
        paymentTotal={state.paymentTotal}
        paymentSubtotal={state.paymentSubtotal}
        paymentTaxTotal={state.paymentTaxTotal}
        hasOutstandingOrders={state.outstandingOrders.length > 0}
        isCustomerCashRequested={isCustomerCashCall}
        paymentMode={state.paymentMode}
        onPaymentModeChange={(mode) => {
          state.setPaymentMode(mode);
          state.setPaymentError(null);
        }}
        paymentRef={state.paymentRef}
        onPaymentRefChange={state.setPaymentRef}
        cashTendered={state.cashTendered}
        onCashTenderedChange={(val) => {
          state.setCashTendered(val);
          state.setPaymentError(null);
        }}
        cashShort={cashShort}
        cashChange={cashChange}
        paymentError={state.paymentError}
        isSubmitting={state.recordPaymentMutation.isPending}
        canConfirm={
          state.paymentOrders.length > 0 &&
          state.paymentTotal > 0 &&
          !(state.paymentMode === "CASH" && (!state.cashTendered || cashShort > 0))
        }
        onBackToOrder={() => {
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
      activeCall={activeCall}
      groupedKitchenOrders={state.groupedKitchenOrders}
      existingLines={displayLines}
      shouldShowExistingLines={shouldShowExistingLines}
      isOccupied={state.isOccupied}
      isLoading={
        state.orderDetailQuery.isPending || state.kitchenTicketsQuery.isPending
      }
      isError={state.orderDetailQuery.isError || state.kitchenTicketsQuery.isError}
      error={state.orderDetailQuery.error ?? state.kitchenTicketsQuery.error}
      isPaid={isPaid}
      orderSource={
        state.existingOrder?.orderSource ??
        primaryOutstandingOrder?.orderSource ??
        resolvedChair.orderSource
      }
      orderNumber={displayOrderNumber}
      resolvedKitchenStatus={state.resolvedKitchenStatus}
      resolvedPaymentStatus={
        state.resolvedPaymentStatus ?? primaryOutstandingOrder?.paymentStatus ?? null
      }
      displayGrandTotal={displayGrandTotal}
      subtotal={displaySubtotal}
      taxTotal={displayTax}
      outstandingOrderCount={state.outstandingOrders.length}
      allTableOrdersServed={state.allTableOrdersServed}
      tableOrdersSuccess={state.tableOrdersQuery.isSuccess}
      isBusy={isBusy}
      servingVariable={state.serveItemMutation.variables}
      servingAllOrderNumber={state.serveAllMutation.variables?.orderNumber}
      isServingItem={state.serveItemMutation.isPending}
      isServingAll={state.serveAllMutation.isPending}
      submitError={state.submitError}
      onBackToFloor={onBackToFloor}
      onAddItems={onAddItems}
      onAttendCall={onAttendCall}
      onServeItem={(ticketId, itemId) =>
        state.serveItemMutation.mutate({ ticketId, itemId })
      }
      onServeAll={(orderNumber, items) =>
        state.serveAllMutation.mutate({ orderNumber, items })
      }
      onOpenPayment={() => {
        state.openCompleteTablePayment(isCustomerCashCall ? "CASH" : undefined);
        onOpenPaymentScreen();
      }}
    />
  );
}
