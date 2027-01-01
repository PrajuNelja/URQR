import { apiClient } from "../../../../lib/apiClient";
import { isTauriRuntime } from "../../../../lib/bridge/bridgeClient";

// ==========================================
// ORDER REQUEST DTO
// ==========================================

export interface OrderPayload {
  items: {
    menuItemId: string;
    quantity: number;
    addonIds?: string[];
    notes?: string;
    courseNumber?: number;
  }[];

  payments: {
    method: "CASH" | "UPI" | "CARD";
    amount: number;
    reference?: string;
  }[];

  tableCode?: string;
  chairCode?: string;
  orderType?: "DINE_IN" | "TAKEAWAY";
}

// ==========================================
// BACKEND ORDER LINE DTO
// ==========================================

export interface OrderLineView {
  id: string;
  menuItemId: string;
  name: string;
  price: number;
  quantity: number;
  discount: number;
  cgst: number;
  sgst: number;
  vat: number;
  lineTotal: number;
  addons?: string[];
}

// ==========================================
// BACKEND ORDER RESPONSE DTO
// ==========================================

export interface OrderView {
  id: string;
  orderNumber: string;

  status: "OPEN" | "COMPLETED" | "CANCELLED";

  paymentStatus: "UNPAID" | "PARTIAL" | "PAID";
  paymentMethod?: "CASH" | "UPI" | "CARD" | "MIXED" | null;

  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  grandTotal: number;

  createdBy: string | null;
  cancelReason?: string | null;
  cancelledAt?: string | null;
  createdAt: string;
  updatedAt: string;
  eventId?: string | null;

  orderSource?: "POS" | "QR_CUSTOMER" | "WAITER";
  tableId?: string | null;
  tableCode?: string | null;
  tableLabel?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  kitchenStatus?: "QUEUED" | "PREPARING" | "READY" | "SERVED" | null;

  items: OrderLineView[];
  openCashDrawer?: boolean;
  refundStatus?: "NONE" | "REFUNDED";
  refundedAmount?: number;
}

export interface PaymentView {
  id: string;
  orderId: string;
  method: "CASH" | "UPI" | "CARD";
  amount: number;
  referenceNo?: string | null;
  createdAt: string;
  paymentStatus: "UNPAID" | "PARTIAL" | "PAID";
  openCashDrawer: boolean;
}

// ==========================================
// CHECKOUT RESULT
// ==========================================

export interface OrderResult {
  orderNumber: string;
  demo: boolean;
  orderId?: string;
  order?: OrderView;
}

// ==========================================
// BACKEND RECEIPT LINE DTO
// ==========================================

export interface ReceiptLineSnapshot {
  name: string;
  price: number;
  quantity: number;
  discount: number;
  cgst: number;
  sgst: number;
  vat: number;
  lineTotal: number;
  addons?: string[];
}

// ==========================================
// BACKEND RECEIPT SNAPSHOT DTO
// ==========================================

export interface ReceiptSnapshot {
  hotelName: string;
  currency: string;
  receiptDetails: Record<string, unknown>;
  orderNumber: string;
  billNumber?: string;
  orderType?: string;
  chairCode?: string;
  settledBy?: string;
  paymentMethod?: string;
  paymentMethods?: string[];
  items: ReceiptLineSnapshot[];
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  grandTotal: number;
  paidAt: string;
}

// ==========================================
// BACKEND RECEIPT RESPONSE DTO
// ==========================================

export interface ReceiptView {
  id: string;
  receiptNumber: string;
  orderId: string;
  settledBy?: string | null;
  snapshot: ReceiptSnapshot;
  createdAt: string;
}

// ==========================================
// COMMON VALIDATION HELPERS
// ==========================================

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isNonEmptyString(
  value: unknown,
): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0
  );
}

// Backend IDs are treated as opaque strings.
// Supports UUIDs and generated business IDs.

function isValidBackendId(
  value: unknown,
): value is string {
  return (
    isNonEmptyString(value) &&
    value === value.trim()
  );
}

function isValidMoney(
  value: unknown,
): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0
  );
}

function isValidTimestamp(
  value: unknown,
): value is string {
  return (
    typeof value === "string" &&
    Number.isFinite(Date.parse(value))
  );
}

// ==========================================
// MOCK MODE CHECK
// ==========================================

function isMockMode(): boolean {
  return (
    import.meta.env.DEV &&
    import.meta.env.VITE_ENABLE_MOCKS === "true" &&
    !isTauriRuntime()
  );
}

// ==========================================
// VALIDATE LIVE ORDER REQUEST
// ==========================================

function validateLivePayload(
  payload: OrderPayload,
): void {
  if (
    !Array.isArray(payload.items) ||
    payload.items.length === 0 ||
    payload.items.length > 100
  ) {
    throw new Error(
      "Order must contain between 1 and 100 item lines.",
    );
  }

  for (const item of payload.items) {
    if (!isValidBackendId(item.menuItemId)) {
      throw new Error(
        "Invalid product ID. A valid backend menu item ID is required.",
      );
    }

    if (
      !Number.isInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > 999
    ) {
      throw new Error(
        "Quantity must be between 1 and 999.",
      );
    }
  }

  const allowDeferredDineInPayment =
    payload.orderType === "DINE_IN" &&
    Array.isArray(payload.payments) &&
    payload.payments.length === 0;

  if (
    !allowDeferredDineInPayment &&
    (!Array.isArray(payload.payments) ||
      payload.payments.length !== 1)
  ) {
    throw new Error(
      "A single payment is required.",
    );
  }

  for (const payment of payload.payments) {
    if (
      payment.method !== "CASH" &&
      payment.method !== "UPI" &&
      payment.method !== "CARD"
    ) {
      throw new Error(
        "Invalid payment method. Use CASH, UPI or CARD.",
      );
    }

    if (
      payment.reference !== undefined &&
      typeof payment.reference !== "string"
    ) {
      throw new Error("Payment reference must be a string.");
    }

    const amountPaise = Math.round(
      payment.amount * 100,
    );

    if (
      !Number.isFinite(payment.amount) ||
      !Number.isSafeInteger(amountPaise) ||
      amountPaise <= 0 ||
      amountPaise > 999999999999 ||
      Math.abs(
        payment.amount - amountPaise / 100,
      ) > 0.0000001
    ) {
      throw new Error(
        "Payment amount must be positive with at most two decimal places.",
      );
    }
  }

  if (
    payload.tableCode !== undefined &&
    !isNonEmptyString(payload.tableCode)
  ) {
    throw new Error("Table code must be a non-empty string.");
  }

  if (
    payload.chairCode !== undefined &&
    !isNonEmptyString(payload.chairCode)
  ) {
    throw new Error("Chair code must be a non-empty string.");
  }

  if (
    payload.orderType !== undefined &&
    payload.orderType !== "DINE_IN" &&
    payload.orderType !== "TAKEAWAY"
  ) {
    throw new Error("Order type must be DINE_IN or TAKEAWAY.");
  }
}

// ==========================================
// VALIDATE BACKEND ORDER LINE
// ==========================================

function isOrderLineView(
  value: unknown,
): value is OrderLineView {
  if (!isRecord(value)) {
    return false;
  }

  return (
    isValidBackendId(value.id) &&
    isValidBackendId(value.menuItemId) &&
    isNonEmptyString(value.name) &&
    isValidMoney(value.price) &&

    typeof value.quantity === "number" &&
    Number.isInteger(value.quantity) &&
    value.quantity >= 1 &&
    value.quantity <= 999 &&

    isValidMoney(value.discount) &&
    isValidMoney(value.cgst) &&
    isValidMoney(value.sgst) &&
    isValidMoney(value.vat) &&
    isValidMoney(value.lineTotal)
  );
}

// ==========================================
// VALIDATE BACKEND ORDER RESPONSE
// ==========================================

function isOrderView(
  value: unknown,
): value is OrderView {
  if (!isRecord(value)) {
    return false;
  }

  return (
    isValidBackendId(value.id) &&
    isNonEmptyString(value.orderNumber) &&

    (
      value.status === "OPEN" ||
      value.status === "COMPLETED" ||
      value.status === "CANCELLED"
    ) &&

    (
      value.paymentStatus === "UNPAID" ||
      value.paymentStatus === "PARTIAL" ||
      value.paymentStatus === "PAID"
    ) &&

    isValidMoney(value.subtotal) &&
    isValidMoney(value.discountTotal) &&
    isValidMoney(value.taxTotal) &&
    isValidMoney(value.grandTotal) &&

    (
      value.createdBy === undefined ||
      value.createdBy === null ||
      isValidBackendId(value.createdBy)
    ) &&
    isValidTimestamp(value.createdAt) &&
    isValidTimestamp(value.updatedAt) &&

    (
      value.cancelReason === undefined ||
      value.cancelReason === null ||
      typeof value.cancelReason === "string"
    ) &&

    (
      value.eventId === undefined ||
      value.eventId === null ||
      isValidBackendId(value.eventId)
    ) &&

    Array.isArray(value.items) &&
    value.items.length > 0 &&
    value.items.every(isOrderLineView)
  );
}

// ==========================================
// SUBMIT ORDER
// ==========================================

export async function submitOrder(
  payload: OrderPayload,

  headers: {
    "Idempotency-Key": string;
  },
): Promise<OrderResult> {
  const mockMode = isMockMode();

  if (
    !isNonEmptyString(
      headers["Idempotency-Key"],
    )
  ) {
    throw new Error(
      "Idempotency key is required.",
    );
  }

  if (!mockMode) {
    validateLivePayload(payload);
  }

  console.info(
    "[ORDER API] Submitting:",
    mockMode ? "MOCK" : "LIVE",
  );

  // Development-only checkout guard removed.
  // Live mode uses the configured API base URL.

  const response =
    await apiClient.post<unknown>(
      "/orders",
      payload,
      {
        headers,

        ...(mockMode
          ? { baseURL: "/api/v1" }
          : {}),
      },
    );

  const data = response.data;

  console.info(
    "[ORDER API] Response status:",
    response.status,
  );

  // ========================================
  // MOCK RESPONSE COMPATIBILITY
  // ========================================

  if (mockMode) {
    if (
      !isRecord(data) ||
      data.status !== "CONFIRMED" ||
      typeof data.id !== "number" ||
      !Number.isSafeInteger(data.id)
    ) {
      throw new Error(
        "Unexpected mock order response.",
      );
    }

    return {
      orderNumber: `DEMO-${data.id}`,
      demo: true,
    };
  }

  // ========================================
  // LIVE BACKEND RESPONSE
  // ========================================

  if (response.status !== 201) {
    throw new Error(
      "Unexpected checkout status. Verify the existing order before retrying.",
    );
  }

  if (!isOrderView(data)) {
    throw new Error(
      "Unexpected backend order response. Verify the existing order before retrying.",
    );
  }

  const isDeferredDineIn =
    payload.orderType === "DINE_IN" && payload.payments.length === 0;

  if (isDeferredDineIn) {
    if (data.status !== "OPEN" && data.status !== "COMPLETED") {
      throw new Error(
        "Unexpected Dine-In order status. Verify the existing order before retrying.",
      );
    }
  } else {
    // A successful prepaid checkout requires a completed order and full payment.
    if (
      data.status !== "COMPLETED" ||
      data.paymentStatus !== "PAID"
    ) {
      throw new Error(
        "Order payment is not fully confirmed. Verify the existing order before retrying.",
      );
    }

    const requestedPaise = Math.round(
      payload.payments[0].amount * 100,
    );

    const confirmedPaise = Math.round(
      data.grandTotal * 100,
    );

    if (requestedPaise !== confirmedPaise) {
      throw new Error(
        "Backend order total differs from the checkout amount. Verify the existing order before retrying.",
      );
    }
  }

  console.info(
    "[ORDER API] Live order confirmed:",
    data.orderNumber,
  );

  return {
    orderId: data.id,
    orderNumber: data.orderNumber,
    demo: false,
    order: data,
  };
}

// ==========================================
// VALIDATE RECEIPT LINE
// ==========================================

function isReceiptLine(
  value: unknown,
): value is ReceiptLineSnapshot {
  if (!isRecord(value)) {
    return false;
  }

  return (
    isNonEmptyString(value.name) &&
    isValidMoney(value.price) &&

    typeof value.quantity === "number" &&
    Number.isInteger(value.quantity) &&
    value.quantity >= 1 &&
    value.quantity <= 999 &&

    isValidMoney(value.discount) &&
    isValidMoney(value.cgst) &&
    isValidMoney(value.sgst) &&
    isValidMoney(value.vat) &&
    isValidMoney(value.lineTotal)
  );
}

// ==========================================
// VALIDATE RECEIPT SNAPSHOT
// ==========================================

function isReceiptSnapshot(
  value: unknown,
): value is ReceiptSnapshot {
  if (!isRecord(value)) {
    return false;
  }

  return (
    isNonEmptyString(value.hotelName) &&
    isNonEmptyString(value.currency) &&
    isRecord(value.receiptDetails) &&
    isNonEmptyString(value.orderNumber) &&

    Array.isArray(value.items) &&
    value.items.length > 0 &&
    value.items.every(isReceiptLine) &&

    isValidMoney(value.subtotal) &&
    isValidMoney(value.discountTotal) &&
    isValidMoney(value.taxTotal) &&
    isValidMoney(value.grandTotal) &&

    isValidTimestamp(value.paidAt)
  );
}

// ==========================================
// VALIDATE BACKEND RECEIPT RESPONSE
// ==========================================

function isReceiptView(
  value: unknown,
): value is ReceiptView {
  if (!isRecord(value)) {
    return false;
  }

  return (
    isValidBackendId(value.id) &&
    isNonEmptyString(value.receiptNumber) &&
    isValidBackendId(value.orderId) &&
    isValidTimestamp(value.createdAt) &&
    isReceiptSnapshot(value.snapshot)
  );
}

// ==========================================
// FETCH RECEIPT USING BACKEND ORDER ID
// ==========================================

export async function fetchOrderReceipt(
  orderId: string,
): Promise<ReceiptView> {
  if (!isValidBackendId(orderId)) {
    throw new Error(
      "Invalid backend order ID.",
    );
  }

  const response =
    await apiClient.get<unknown>(
      `/orders/${encodeURIComponent(orderId)}/receipt`,
    );

  if (response.status !== 200) {
    throw new Error(
      "Unable to retrieve the order receipt.",
    );
  }

  if (!isReceiptView(response.data)) {
    throw new Error(
      "Invalid backend receipt response.",
    );
  }

  if (response.data.orderId !== orderId) {
    throw new Error(
      "Receipt does not match the confirmed order.",
    );
  }

  console.info(
    "[RECEIPT API] Receipt retrieved:",
    response.data.receiptNumber,
  );

  return response.data;
}

// ==========================================
// CANCEL ORDER (DAY 10)
// ==========================================

export interface CancelOrderRequest {
  reason: string;
  refundConfirmed: boolean;
  noRefund?: boolean;
}

export interface CancelledOrderView extends OrderView {
  status: "CANCELLED";
  cancelReason: string;
  cancelledAt: string;
  refundStatus: "NONE" | "REFUNDED";
  refundedAmount: number;
}

export async function cancelOrder(
  orderId: string,
  reason: string,
  refundConfirmed: boolean,
  noRefund = false,
): Promise<CancelledOrderView> {
  if (!isValidBackendId(orderId)) {
    throw new Error("Invalid backend order ID.");
  }

  const trimmedReason = typeof reason === "string" ? reason.trim() : "";

  if (!trimmedReason || trimmedReason.length > 500) {
    throw new Error("Cancellation reason must contain 1 to 500 characters.");
  }

  if (typeof refundConfirmed !== "boolean") {
    throw new Error("Refund confirmation must be a boolean.");
  }

  const payload: CancelOrderRequest = {
    reason: trimmedReason,
    refundConfirmed,
    ...(noRefund ? { noRefund: true } : {}),
  };

  // Keep Axios errors intact so the Dashboard can read
  // response.status and the backend's error message (400/403/409).
  const response = await apiClient.post<unknown>(
    `/orders/${encodeURIComponent(orderId)}/cancel`,
    payload,
  );

  const data = response.data;

  if (
    response.status !== 200 ||
    !isOrderView(data) ||
    data.id !== orderId ||
    data.status !== "CANCELLED" ||
    !isNonEmptyString(data.cancelReason) ||
    !isValidTimestamp(data.cancelledAt) ||
    (data.refundStatus !== "NONE" && data.refundStatus !== "REFUNDED") ||
    !isValidMoney(data.refundedAmount)
  ) {
    throw new Error(
      "Unexpected cancellation response. Verify the order status before retrying.",
    );
  }

  return {
    ...data,
    status: data.status,
    cancelReason: data.cancelReason,
    cancelledAt: data.cancelledAt,
    refundStatus: data.refundStatus,
    refundedAmount: data.refundedAmount,
  };
}

// ==========================================
// RECORD PAYMENT / SETTLE OPEN QR ORDER (PHASE 3)
// ==========================================

function isPaymentView(value: unknown): value is PaymentView {
  if (!isRecord(value)) {
    return false;
  }

  return (
    isValidBackendId(value.id) &&
    isValidBackendId(value.orderId) &&
    (value.method === "CASH" || value.method === "UPI" || value.method === "CARD") &&
    isValidMoney(value.amount) &&
    value.amount > 0 &&
    isValidTimestamp(value.createdAt) &&
    (
      value.paymentStatus === "UNPAID" ||
      value.paymentStatus === "PARTIAL" ||
      value.paymentStatus === "PAID"
    ) &&
    typeof value.openCashDrawer === "boolean"
  );
}

/**
 * Records a payment against an OPEN order (`POST /api/v1/orders/{orderId}/payments`)
 * to settle QR_CUSTOMER or partial POS orders from OPEN -> COMPLETED/PAID.
 */
export async function recordPayment(
  orderId: string,
  method: "CASH" | "UPI" | "CARD",
  idempotencyKey: string,
): Promise<PaymentView>;
export async function recordPayment(
  orderId: string,
  method: "CASH" | "UPI" | "CARD",
  idempotencyKey: string,
  amount: number,
  referenceNo?: string,
): Promise<PaymentView>;
export async function recordPayment(
  orderId: string,
  method: "CASH" | "UPI" | "CARD",
  amount: number,
  idempotencyKey: string,
  referenceNo?: string,
): Promise<PaymentView>;
export async function recordPayment(
  orderId: string,
  method: "CASH" | "UPI" | "CARD",
  idempotencyKeyOrAmount: string | number,
  amountOrIdempotencyKey?: number | string,
  referenceNo?: string,
): Promise<PaymentView> {
  if (!isValidBackendId(orderId)) {
    throw new Error("Invalid backend order ID.");
  }

  if (method !== "CASH" && method !== "UPI" && method !== "CARD") {
    throw new Error("Invalid payment method. Use CASH, UPI or CARD.");
  }

  const idempotencyKey =
    typeof idempotencyKeyOrAmount === "string"
      ? idempotencyKeyOrAmount
      : String(amountOrIdempotencyKey ?? "");

  if (!isNonEmptyString(idempotencyKey)) {
    throw new Error("Idempotency key is required.");
  }

  let amount =
    typeof idempotencyKeyOrAmount === "number"
      ? idempotencyKeyOrAmount
      : typeof amountOrIdempotencyKey === "number"
        ? amountOrIdempotencyKey
        : undefined;

  if (amount === undefined) {
    const orderResponse = await apiClient.get<unknown>(
      `/orders/${encodeURIComponent(orderId)}`,
    );
    if (!isOrderView(orderResponse.data)) {
      throw new Error("Unable to resolve order total for payment settlement.");
    }
    if (orderResponse.data.status !== "OPEN" || orderResponse.data.paymentStatus === "PAID") {
      throw new Error("Order is already settled or not open for payment.");
    }
    amount = orderResponse.data.grandTotal;
  }

  const amountPaise = Math.round(amount * 100);
  if (
    !Number.isFinite(amount) ||
    !Number.isSafeInteger(amountPaise) ||
    amountPaise <= 0 ||
    amountPaise > 999999999999 ||
    Math.abs(amount - amountPaise / 100) > 0.0000001
  ) {
    throw new Error(
      "Payment amount must be positive with at most two decimal places.",
    );
  }

  const trimmedReference =
    typeof referenceNo === "string" && referenceNo.trim()
      ? referenceNo.trim()
      : undefined;

  const response = await apiClient.post<unknown>(
    `/orders/${encodeURIComponent(orderId)}/payments`,
    {
      method,
      amount,
      ...(trimmedReference ? { referenceNo: trimmedReference } : {}),
    },
    {
      headers: {
        "Idempotency-Key": idempotencyKey.trim(),
      },
    },
  );

  if (!isPaymentView(response.data) || response.data.orderId !== orderId) {
    throw new Error("Unexpected payment confirmation response.");
  }

  return response.data;
}

/** Settles every selected order as one atomic staff payment transaction. */
export async function recordGroupedPayment(
  orderIds: readonly string[],
  method: "CASH" | "UPI" | "CARD",
  referenceNo?: string,
): Promise<PaymentView[]> {
  const ids = Array.from(new Set(orderIds.map((orderId) => orderId.trim()).filter(Boolean)));
  if (ids.length < 2 || ids.length > 100 || ids.some((orderId) => !isValidBackendId(orderId))) {
    throw new Error("Choose between 2 and 100 valid open orders for a shared payment.");
  }
  if (method !== "CASH" && method !== "UPI" && method !== "CARD") {
    throw new Error("Invalid payment method. Use CASH, UPI or CARD.");
  }

  const trimmedReference = referenceNo?.trim();
  const response = await apiClient.post<unknown>("/orders/group-payments", {
    orderIds: ids,
    method,
    ...(trimmedReference ? { referenceNo: trimmedReference } : {}),
  });
  if (
    !Array.isArray(response.data) ||
    response.data.length !== ids.length ||
    !response.data.every(isPaymentView)
  ) {
    throw new Error("Unexpected grouped payment confirmation response.");
  }
  const returnedOrderIds = new Set(response.data.map((payment) => payment.orderId));
  if (ids.some((orderId) => !returnedOrderIds.has(orderId))) {
    throw new Error("The grouped payment response did not include every selected order.");
  }
  return response.data;
}
