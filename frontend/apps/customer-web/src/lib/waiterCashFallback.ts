import {
  applyDevPaymentOutcome,
  createCustomerServiceRequest,
  isCustomerApiError,
} from "./customerApi";
import { formatINR } from "./money";
import { CHAIR_ROUTE_SENTINEL, useSessionStore, type WaiterRequestedMode } from "../stores/sessionStore";

export interface WaiterCashFallbackParams {
  orderId: string;
  trackingToken: string;
  intentId?: string | null;
  hotelCode?: string | null;
  tableCode?: string | null;
  chairCode?: string | null;
  qrToken?: string | null;
  orderNumbersText: string;
  totalPaise: number;
  failureReasonText?: string | null;
  orderIds: string[];
  requestedMode?: WaiterRequestedMode;
}

/**
 * Releases any open Self-Pay reservation cleanly, notifies the chair's assigned
 * waiter for Cash / in-person settlement, and marks local session state.
 */
export async function requestWaiterCashFallback(
  params: WaiterCashFallbackParams,
): Promise<void> {
  const session = useSessionStore.getState();
  const resolvedHotel =
    params.hotelCode ||
    session.hotelCode ||
    (params.chairCode ? CHAIR_ROUTE_SENTINEL : "");
  const resolvedTable =
    params.tableCode ||
    params.chairCode ||
    session.tableCode ||
    session.chairCode ||
    "";

  if (!resolvedHotel || !resolvedTable) {
    throw new Error("Chair details are missing. Please call your waiter.");
  }

  // Release any active pending/failed Self-Pay intent first (best-effort)
  if (params.intentId && params.trackingToken) {
    try {
      await applyDevPaymentOutcome(
        params.orderId,
        params.trackingToken,
        params.intentId,
        { outcome: "CANCELLED", orderIds: params.orderIds },
      );
    } catch {
      // Even if gateway release fails or is unreachable, still notify waiter immediately
    }
  }

  const formattedTotal = formatINR(params.totalPaise);
  const reasonPrefix = params.failureReasonText?.trim()
    ? `Self Pay issue (${params.failureReasonText.trim()}) — `
    : "";
  const message = `${reasonPrefix}Pay via Waiter Requested (${formattedTotal}) for ${params.orderNumbersText || `#${params.orderId}`} — Confirm payment option at chair`;
  const payloadMessage = message.slice(0, 500);

  try {
    await createCustomerServiceRequest(
      resolvedHotel,
      resolvedTable,
      {
        requestType: "BILL_SETTLEMENT",
        message: payloadMessage,
      },
      { qrToken: params.qrToken ?? session.qrToken ?? undefined },
    );
  } catch (err) {
    if (isCustomerApiError(err) && err.status === 409) {
      await createCustomerServiceRequest(
        resolvedHotel,
        resolvedTable,
        {
          requestType: "WAITER_CALL",
          message: payloadMessage,
        },
        { qrToken: params.qrToken ?? session.qrToken ?? undefined },
      );
    } else {
      throw err;
    }
  }

  const resolvedRequestedMode: WaiterRequestedMode =
    params.requestedMode ?? "WAITER";
  session.setPaymentSelection(
    resolvedRequestedMode === "UPI" || resolvedRequestedMode === "CARD"
      ? resolvedRequestedMode
      : "CASH",
    "WAITER_PAY",
  );
  session.markWaiterPaymentRequested(params.orderIds, resolvedRequestedMode);
}
