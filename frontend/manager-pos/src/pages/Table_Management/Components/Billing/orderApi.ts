
import { apiClient } from "../../../../lib/apiClient";
import { isTauriRuntime } from "../../../../lib/bridge/bridgeClient";

// ==========================================
// ORDER REQUEST DTO
// ==========================================

export interface OrderPayload {
  items: {
    menuItemId: string;
    quantity: number;
  }[];

  payments: {
    method: "CASH";
    amount: number;
    reference?: string;
  }[];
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
}

// ==========================================
// BACKEND ORDER RESPONSE DTO
// ==========================================

export interface OrderView {
  id: string;
  orderNumber: string;

  status:
    | "OPEN"
    | "COMPLETED"
    | "CANCELLED";

  paymentStatus:
    | "UNPAID"
    | "PARTIAL"
    | "PAID";

  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  grandTotal: number;

  createdBy: string;
  cancelReason?: string | null;
  createdAt: string;
  updatedAt: string;
  eventId?: string;

  items: OrderLineView[];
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
// UUID VALIDATION
// ==========================================

function isValidBusinessId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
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
// VALIDATE LIVE REQUEST
// ==========================================

function validateLivePayload(
  payload: OrderPayload
): void {
  if (
    payload.items.length === 0 ||
    payload.items.length > 100
  ) {
    throw new Error(
      "Invalid number of order items."
    );
  }

  for (const item of payload.items) {
    if (!isValidBusinessId(item.menuItemId)) {
      throw new Error(
        "Invalid product ID. Checkout requires a valid backend menu item ID."
      );
    }

    if (
      !Number.isInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > 999
    ) {
      throw new Error(
        "Invalid product quantity."
      );
    }
  }

  if (payload.payments.length !== 1) {
    throw new Error(
      "A single cash payment is required."
    );
  }

  for (const payment of payload.payments) {
    const amountPaise = Math.round(
      payment.amount * 100
    );

    if (
      payment.method !== "CASH" ||
      !Number.isFinite(payment.amount) ||
      !Number.isSafeInteger(amountPaise) ||
      amountPaise <= 0 ||
      Math.abs(
        payment.amount - amountPaise / 100
      ) > 0.0000001
    ) {
      throw new Error(
        "Invalid cash payment amount."
      );
    }
  }
}

// ==========================================
// VALIDATE LIVE ORDER RESPONSE
// ==========================================

function isOrderView(
  value: unknown
): value is OrderView {
  if (
    typeof value !== "object" ||
    value === null
  ) {
    return false;
  }

  const data =
    value as Record<string, unknown>;

  return (
    isValidBusinessId(data.id) &&
    typeof data.orderNumber === "string" &&
    data.orderNumber.trim().length > 0 &&

    (
      data.status === "OPEN" ||
      data.status === "COMPLETED" ||
      data.status === "CANCELLED"
    ) &&

    (
      data.paymentStatus === "UNPAID" ||
      data.paymentStatus === "PARTIAL" ||
      data.paymentStatus === "PAID"
    ) &&

    typeof data.subtotal === "number" &&
    Number.isFinite(data.subtotal) &&

    typeof data.discountTotal === "number" &&
    Number.isFinite(data.discountTotal) &&

    typeof data.taxTotal === "number" &&
    Number.isFinite(data.taxTotal) &&

    typeof data.grandTotal === "number" &&
    Number.isFinite(data.grandTotal) &&
    data.grandTotal >= 0 &&

    typeof data.createdAt === "string" &&
    Number.isFinite(
      Date.parse(data.createdAt)
    ) &&

    Array.isArray(data.items)
  );
}

// ==========================================
// SUBMIT ORDER
// ==========================================

export async function submitOrder(
  payload: OrderPayload,

  headers: {
    "Idempotency-Key": string;
  }
): Promise<OrderResult> {
  const mockMode = isMockMode();

  if (!headers["Idempotency-Key"]?.trim()) {
    throw new Error(
      "Idempotency key is required."
    );
  }

  if (!mockMode) {
    validateLivePayload(payload);
  }

  console.info(
    "[ORDER API] Submitting:",
    mockMode ? "MOCK" : "LIVE"
  );

  // Use the configured backend API base URL.
  // No development-only checkout guard.

  const response =
    await apiClient.post<unknown>(
      "/orders",
      payload,
      {
        headers,
        ...(mockMode
          ? { baseURL: "/api/v1" }
          : {}),
      }
    );

  const data = response.data;

  console.info(
    "[ORDER API] Response status:",
    response.status
  );

  // ========================================
  // MOCK RESPONSE COMPATIBILITY
  // ========================================

  if (mockMode) {
    if (
      typeof data !== "object" ||
      data === null ||
      !("status" in data) ||
      data.status !== "CONFIRMED" ||
      !("id" in data) ||
      typeof data.id !== "number" ||
      !Number.isSafeInteger(data.id)
    ) {
      throw new Error(
        "Unexpected mock order response."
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
      "Unexpected checkout status. Verify the existing order before retrying."
    );
  }

  if (!isOrderView(data)) {
    throw new Error(
      "Unexpected backend order response. Verify the existing order before retrying."
    );
  }

  if (
    data.status !== "COMPLETED" ||
    data.paymentStatus !== "PAID"
  ) {
    throw new Error(
      "Order payment is not fully confirmed. Verify the existing order before retrying."
    );
  }

  const requestedPaise = Math.round(
    payload.payments[0].amount * 100
  );

  const confirmedPaise = Math.round(
    data.grandTotal * 100
  );

  if (requestedPaise !== confirmedPaise) {
    throw new Error(
      "Backend order total differs from the checkout amount. Verify the order before retrying."
    );
  }

  console.info(
    "[ORDER API] Live order confirmed:",
    data.orderNumber
  );

  return {
    orderId: data.id,
    orderNumber: data.orderNumber,
    demo: false,
    order: data,
  };
}
