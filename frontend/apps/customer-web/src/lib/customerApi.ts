import axios from "axios";
import { z } from "zod";
import {
  ChairSplitAccessSchema,
  ChairSplitBillStateSchema,
  ChairSplitSharePaymentSchema,
  CreatePublicOrderRequestSchema,
  CreatePublicOrderResponseSchema,
  PublicMenuResponseSchema,
  PublicOrderTrackingResponseSchema,
  PublicRealtimeTokenRequestSchema,
  PublicRealtimeTokenResponseSchema,
  PublicStationProgressSchema,
  type ChairSplitAccessResponse,
  type ChairSplitBillStateResponse,
  type ChairSplitMode,
  type ChairSplitSharePaymentResponse,
  type CreatePublicOrderRequest,
  type CreatePublicOrderResponse,
  type PublicMenuResponse,
  type PublicOrderStatus,
  type PublicOrderTrackingResponse,
  type PublicRealtimeTokenResponse,
} from "@urqr/types";
import { computeRatePaise, isOrderSettledPaid } from "./money";
import {
  CHAIR_ROUTE_SENTINEL,
  useSessionStore,
} from "../stores/sessionStore";

export const publicApiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || "/api/v1",
  timeout: 10000,
});

// Phase 4 customer checkout/feedback extensions (kept local until @urqr/types Sync 1 merge)
export const PublicPaymentIntentMethodSchema = z.enum(["UPI", "CARD"]);
export type PublicPaymentIntentMethod = z.infer<
  typeof PublicPaymentIntentMethodSchema
>;

export const CreatePublicPaymentIntentRequestSchema = z
  .object({
    method: PublicPaymentIntentMethodSchema,
  })
  .strict();
export type CreatePublicPaymentIntentRequest = z.infer<
  typeof CreatePublicPaymentIntentRequestSchema
>;

export const PublicPaymentIntentResponseSchema = z.object({
  intentId: z.string().min(1),
  orderId: z.string().min(1),
  amountPaise: z.number().int().nonnegative(),
  currency: z.string().min(1).default("INR"),
  method: PublicPaymentIntentMethodSchema,
  upiUri: z.string().min(1).nullable().optional(),
  upiUrl: z.string().min(1).nullable().optional(),
  paymentUrl: z.string().min(1).nullable().optional(),
  providerTransactionId: z.string().min(1).nullable().optional(),
  status: z.string().min(1),
});
export type PublicPaymentIntentResponse = z.infer<
  typeof PublicPaymentIntentResponseSchema
>;

export const GroupPaymentIntentResponseSchema = z.object({
  intentId: z.string().min(1),
  orderIds: z.array(z.string()),
  amountPaise: z.number().int().nonnegative(),
  currency: z.string().min(1).default("INR"),
  method: z.enum(["CASH", "UPI", "CARD"]),
  status: z.string().min(1),
  paymentUrl: z.string().nullable().optional(),
  upiUrl: z.string().nullable().optional(),
  providerTransactionId: z.string().nullable().optional(),
  expiresAt: z.string().nullable().optional(),
});

export type GroupPaymentIntentResponse = z.infer<
  typeof GroupPaymentIntentResponseSchema
>;

export const SubmitOrderFeedbackRequestSchema = z
  .object({
    rating: z.number().int().min(1).max(5),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  })
  .strict();
export type SubmitOrderFeedbackRequest = z.infer<
  typeof SubmitOrderFeedbackRequestSchema
>;

export const SubmitOrderFeedbackResponseSchema = z.object({
  saved: z.boolean().default(true),
  orderId: z.string().min(1).optional(),
  rating: z.number().int().min(1).max(5).optional(),
  tags: z.array(z.string()).optional(),
});
export type SubmitOrderFeedbackResponse = z.infer<
  typeof SubmitOrderFeedbackResponseSchema
>;

export const CreateCustomerServiceRequestSchema = z
  .object({
    requestType: z.enum(["WAITER_CALL", "BILL_SETTLEMENT"]),
    message: z.string().trim().min(1).max(500),
  })
  .strict();
export type CreateCustomerServiceRequest = z.infer<
  typeof CreateCustomerServiceRequestSchema
>;

export const CustomerServiceRequestResponseSchema = z.object({
  id: z.string().min(1),
  tableCode: z.string().nullable().optional(),
  chairCode: z.string().nullable().optional(),
  tableLabel: z.string().min(1),
  requestType: z.enum(["WAITER_CALL", "BILL_SETTLEMENT"]),
  message: z.string(),
  status: z.enum(["OPEN", "ATTENDED"]),
  createdAt: z.string().min(1),
});
export type CustomerServiceRequestResponse = z.infer<
  typeof CustomerServiceRequestResponseSchema
>;

export const PublicOrderItemExtendedSchema = z.object({
  id: z.string().min(1).optional(),
  menuItemId: z.string().min(1),
  name: z.string().min(1),
  imageUrl: z.string().nullable().optional(),
  quantity: z.number().int().positive(),
  unitPricePaise: z.number().int().nonnegative(),
  lineTotalPaise: z.number().int().nonnegative(),
  notes: z.string().nullable().optional(),
  addons: z.array(z.string()).nullable().optional(),
  kitchenStatus: z.enum(["QUEUED", "PREPARING", "READY", "SERVED", "CANCELLED"]).optional(),
  kitchenUpdatedAt: z.string().nullable().optional(),
  preTaxTotalPaise: z.number().int().nonnegative().nullable().optional(),
  discountPaise: z.number().int().nonnegative().nullable().optional(),
  cgstPaise: z.number().int().nonnegative().nullable().optional(),
  sgstPaise: z.number().int().nonnegative().nullable().optional(),
  vatPaise: z.number().int().nonnegative().nullable().optional(),
  kitchenStation: z.string().nullable().optional(),
  stationLabel: z.string().nullable().optional(),
  basePrepMinutes: z.number().int().positive().nullable().optional(),
  etaStatus: z.string().nullable().optional(),
  etaMinMinutes: z.number().int().nonnegative().nullable().optional(),
  etaMaxMinutes: z.number().int().nonnegative().nullable().optional(),
  etaLabel: z.string().nullable().optional(),
  overdue: z.boolean().nullable().optional(),
});
export type PublicOrderItemExtended = z.infer<
  typeof PublicOrderItemExtendedSchema
>;

export const PublicOrderTrackingExtendedSchema =
  PublicOrderTrackingResponseSchema.extend({
    items: z.array(PublicOrderItemExtendedSchema),
    chairCode: z.string().nullable().optional(),
    status: z.string().nullable().optional(),
    cgstPaise: z.number().int().nonnegative().optional(),
    sgstPaise: z.number().int().nonnegative().optional(),
    vatPaise: z.number().int().nonnegative().nullable().optional(),
    discountPaise: z.number().int().nonnegative().nullable().optional(),
    hotelGstin: z.string().nullable().optional(),
    hotelAddress: z.string().nullable().optional(),
    hotelPhone: z.string().nullable().optional(),
    receiptNumber: z.string().nullable().optional(),
    billNumber: z.string().nullable().optional(),
    paymentStatus: z.string().nullable().optional(),
    paymentMethod: z.string().nullable().optional(),
    paymentMode: z.string().nullable().optional(),
    settledBy: z.string().nullable().optional(),
    waiterPaymentMode: z.enum(["CASH", "UPI", "CARD"]).nullable().optional(),
    waiterUpiUri: z.string().nullable().optional(),
    waiterPaymentAmountPaise: z.number().int().nonnegative().nullable().optional(),
    receiptCreatedAt: z.string().nullable().optional(),
    paidAt: z.string().nullable().optional(),
    paidPaise: z.number().int().nonnegative().nullable().optional(),
    balanceDuePaise: z.number().int().nonnegative().nullable().optional(),
    feedbackRating: z.number().int().min(1).max(5).nullable().optional(),
    feedbackTags: z.array(z.string()).nullable().optional(),
    feedbackCreatedAt: z.string().nullable().optional(),
    receiptHeader: z.string().nullable().optional(),
    receiptFooter: z.string().nullable().optional(),
    selfCheckoutEnabled: z.boolean().nullable().optional(),
    payAtCounterEnabled: z.boolean().nullable().optional(),
    liveEtaEnabled: z.boolean().nullable().optional(),
    serverTime: z.string().nullable().optional(),
    etaStatus: z.string().nullable().optional(),
    etaMinMinutes: z.number().int().nonnegative().nullable().optional(),
    etaMaxMinutes: z.number().int().nonnegative().nullable().optional(),
    etaLabel: z.string().nullable().optional(),
    etaOverdue: z.boolean().nullable().optional(),
    stationProgress: z.array(PublicStationProgressSchema).nullable().optional(),
  });
export type PublicOrderTrackingExtended = z.infer<
  typeof PublicOrderTrackingExtendedSchema
>;

export type CustomerApiErrorCode =
  | "BAD_REQUEST"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "UNAVAILABLE"
  | "VALIDATION_ERROR"
  | "NETWORK_ERROR"
  | "API_ERROR";

export interface PublicPriceChangeEntry {
  menuItemId: string;
  name: string;
  expectedUnitPricePaise: number;
  currentUnitPricePaise: number;
  reason: string;
}

export interface CustomerApiErrorDetails {
  code: CustomerApiErrorCode;
  message: string;
  status?: number;
  serverCode?: string;
  priceChanges?: PublicPriceChangeEntry[];
  cause?: unknown;
}

export class CustomerApiError extends Error {
  readonly code: CustomerApiErrorCode;
  readonly status?: number;
  readonly serverCode?: string;
  readonly priceChanges?: PublicPriceChangeEntry[];
  override readonly cause?: unknown;

  constructor(details: CustomerApiErrorDetails) {
    super(details.message);
    this.name = "CustomerApiError";
    this.code = details.code;
    this.status = details.status;
    this.serverCode = details.serverCode;
    this.priceChanges = details.priceChanges;
    this.cause = details.cause;
  }
}

export function isCustomerApiError(error: unknown): error is CustomerApiError {
  return error instanceof CustomerApiError;
}

let mockModeOverride: boolean | null = null;

export function setMockApiModeForTests(enabled: boolean | null): void {
  mockModeOverride = enabled;
}

export function isMockApiEnabled(): boolean {
  if (mockModeOverride !== null) {
    return mockModeOverride;
  }
  const envFlag = import.meta.env.VITE_ENABLE_MOCKS;
  if (envFlag === "true" && (import.meta.env.DEV || import.meta.env.VITEST)) {
    return true;
  }
  if (envFlag === "false") {
    return false;
  }
  return Boolean(import.meta.env.VITEST);
}

export interface PublicTableRequestOptions {
  signal?: AbortSignal;
  qrToken?: string;
}

function normalizeRequestOptions(
  signalOrOptions?: AbortSignal | PublicTableRequestOptions,
): PublicTableRequestOptions {
  if (!signalOrOptions) {
    return {};
  }
  if (
    typeof AbortSignal !== "undefined" &&
    signalOrOptions instanceof AbortSignal
  ) {
    return { signal: signalOrOptions };
  }
  if (
    "aborted" in signalOrOptions &&
    !("signal" in signalOrOptions) &&
    !("qrToken" in signalOrOptions)
  ) {
    return { signal: signalOrOptions as AbortSignal };
  }
  return signalOrOptions as PublicTableRequestOptions;
}

function resolveActiveQrToken(
  hotelCode: string,
  tableCode: string,
  explicitQrToken?: string,
): string | undefined {
  const direct = explicitQrToken?.trim();
  if (direct) {
    return direct;
  }
  const session = useSessionStore.getState();
  if (
    session.qrToken?.trim() &&
    (session.hotelCode === hotelCode ||
      hotelCode === CHAIR_ROUTE_SENTINEL) &&
    (!session.tableCode || session.tableCode === tableCode)
  ) {
    return session.qrToken.trim();
  }
  return undefined;
}

export function createIdempotencyKey(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function extractAxiosResponse(
  error: unknown,
): { status?: number; data?: unknown } | undefined {
  if (axios.isAxiosError(error)) {
    return error.response
      ? { status: error.response.status, data: error.response.data }
      : {};
  }
  if (typeof error === "object" && error !== null && "response" in error) {
    const response = (error as { response?: unknown }).response;
    if (typeof response === "object" && response !== null) {
      const { status, data } = response as { status?: unknown; data?: unknown };
      return {
        status: typeof status === "number" ? status : undefined,
        data,
      };
    }
  }
  return undefined;
}

function extractServerPayload(data: unknown): {
  message?: string;
  serverCode?: string;
  priceChanges?: PublicPriceChangeEntry[];
} {
  if (typeof data !== "object" || data === null) {
    return {};
  }
  const record = data as Record<string, unknown>;
  let message: string | undefined;
  for (const key of ["message", "detail", "error"]) {
    const candidate = record[key];
    if (typeof candidate === "string" && candidate.trim().length > 0) {
      message = candidate.trim();
      break;
    }
  }
  const serverCode =
    typeof record.code === "string" && record.code.trim().length > 0
      ? record.code.trim()
      : undefined;
  const rawPriceChanges = Array.isArray(record.priceChanges)
    ? record.priceChanges
    : undefined;
  const priceChanges = rawPriceChanges
    ?.map((entry) => {
      if (!entry || typeof entry !== "object") return null;
      const obj = entry as Record<string, unknown>;
      if (
        typeof obj.menuItemId !== "string" ||
        typeof obj.name !== "string" ||
        typeof obj.expectedUnitPricePaise !== "number" ||
        typeof obj.currentUnitPricePaise !== "number"
      ) {
        return null;
      }
      return {
        menuItemId: obj.menuItemId,
        name: obj.name,
        expectedUnitPricePaise: obj.expectedUnitPricePaise,
        currentUnitPricePaise: obj.currentUnitPricePaise,
        reason: typeof obj.reason === "string" ? obj.reason : "Price Updated",
      } satisfies PublicPriceChangeEntry;
    })
    .filter((entry): entry is PublicPriceChangeEntry => entry !== null);
  return {
    message,
    serverCode,
    ...(priceChanges && priceChanges.length > 0 ? { priceChanges } : {}),
  };
}

export function mapCustomerApiError(error: unknown): CustomerApiError {
  if (error instanceof CustomerApiError) {
    return error;
  }

  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    const path = issue?.path?.length ? `${issue.path.join(".")}: ` : "";
    return new CustomerApiError({
      code: "VALIDATION_ERROR",
      message: `Contract validation failed (${path}${issue?.message ?? "invalid payload"}).`,
      cause: error,
    });
  }

  const httpResponse = extractAxiosResponse(error);
  if (httpResponse !== undefined) {
    const { status, data } = httpResponse;
    const { message, serverCode, priceChanges } = extractServerPayload(data);

    if (status === 400 || status === 422) {
      return new CustomerApiError({
        code: "BAD_REQUEST",
        status,
        serverCode,
        message: message ?? "Please check your order details and try again.",
        cause: error,
      });
    }
    if (status === 403) {
      return new CustomerApiError({
        code: "FORBIDDEN",
        status: 403,
        serverCode,
        message: message ?? "This order tracking link is invalid or expired.",
        cause: error,
      });
    }
    if (status === 404) {
      return new CustomerApiError({
        code: "NOT_FOUND",
        status: 404,
        serverCode,
        message: message ?? "Table QR or order could not be found.",
        cause: error,
      });
    }
    if (status === 409) {
      return new CustomerApiError({
        code: "CONFLICT",
        status: 409,
        serverCode,
        priceChanges,
        message:
          message ??
          "One or more items changed availability. Please review your cart.",
        cause: error,
      });
    }
    if (status === 429) {
      return new CustomerApiError({
        code: "RATE_LIMITED",
        status: 429,
        serverCode,
        message: "Too many requests right now. Please wait a moment and tap Try Again.",
        cause: error,
      });
    }
    if (status === 503) {
      return new CustomerApiError({
        code: "UNAVAILABLE",
        status: 503,
        serverCode,
        message: message ?? "Restaurant ordering service is temporarily busy.",
        cause: error,
      });
    }
    if (typeof status === "number") {
      return new CustomerApiError({
        code: "API_ERROR",
        status,
        serverCode,
        message: message ?? `Ordering API failed with status ${status}.`,
        cause: error,
      });
    }

    return new CustomerApiError({
      code: "NETWORK_ERROR",
      message:
        error instanceof Error && error.message
          ? error.message
          : "Unable to reach the ordering service.",
      cause: error,
    });
  }

  return new CustomerApiError({
    code: "API_ERROR",
    message:
      error instanceof Error && error.message
        ? error.message
        : "Unexpected ordering client error.",
    cause: error,
  });
}

// ---------------------------------------------------------------------------
// Standalone Wave 1 Mock Engine (Zero Backend / Design Blocker)
// ---------------------------------------------------------------------------

interface MockOrderRecord {
  hotelId: string;
  hotelName: string;
  hotelCode: string;
  tableCode: string;
  tableLabel: string;
  trackingToken: string;
  orderSource?: "QR_CUSTOMER" | "WAITER" | "POS";
  data: PublicOrderTrackingExtended;
}

const MOCK_HOTEL_NAMES: Record<
  string,
  {
    hotelId: string;
    hotelName: string;
    hotelGstin: string;
    hotelAddress: string;
    hotelPhone: string;
  }
> = {
  GRANDHORIZON: {
    hotelId: "HTLGRA0001",
    hotelName: "Grand Horizon Hotel & Restaurant",
    hotelGstin: "29ABCDE1234F1Z5",
    hotelAddress: "14 Garden Lane, Indiranagar, Bengaluru",
    hotelPhone: "080-4567-8910",
  },
  HTLGRA0001: {
    hotelId: "HTLGRA0001",
    hotelName: "Grand Horizon Hotel & Restaurant",
    hotelGstin: "29ABCDE1234F1Z5",
    hotelAddress: "14 Garden Lane, Indiranagar, Bengaluru",
    hotelPhone: "080-4567-8910",
  },
  ROYALORCHID: {
    hotelId: "HTLORA0002",
    hotelName: "Royal Orchid Bistro",
    hotelGstin: "29FGHIJ5678K1Z2",
    hotelAddress: "88 Lavelle Road, Bengaluru",
    hotelPhone: "080-4112-7788",
  },
};

const MOCK_CATEGORIES = [
  { id: "cat-starters", name: "Starters", sortOrder: 1 },
  { id: "cat-mains", name: "South Indian & Mains", sortOrder: 2 },
  { id: "cat-beverages", name: "Beverages", sortOrder: 3 },
];

const MOCK_ITEMS = [
  {
    id: "MENUGRA0001",
    categoryId: "cat-mains",
    name: "Ghee Roast Masala Dosa",
    pricePaise: 14000,
    cgstRate: 2.5,
    sgstRate: 2.5,
    available: true,
    veg: true,
    description: "Crisp fermented crepe roasted in pure ghee with potato masala and three chutneys.",
    addons: [
      { id: "mock-addon-ghee", name: "Extra Ghee", priceDeltaPaise: 0, available: true, sortOrder: 0 },
    ],
  },
  {
    id: "MENUGRA0002",
    categoryId: "cat-beverages",
    name: "Madras Filter Coffee",
    pricePaise: 6000,
    cgstRate: 2.5,
    sgstRate: 2.5,
    available: true,
    veg: true,
    description: "Traditional brass-davara decoction coffee with frothed farm milk.",
  },
  {
    id: "MENUGRA0003",
    categoryId: "cat-starters",
    name: "Crispy Paneer 65",
    pricePaise: 22000,
    cgstRate: 2.5,
    sgstRate: 2.5,
    available: true,
    veg: true,
    description: "Curry-leaf tempered cottage cheese tossed in crushed peppercorns.",
    addons: [
      { id: "mock-addon-spicy", name: "Less Spicy", priceDeltaPaise: 0, available: true, sortOrder: 0 },
    ],
  },
  {
    id: "MENUGRA0004",
    categoryId: "cat-mains",
    name: "Malabar Chicken Biryani",
    pricePaise: 32000,
    cgstRate: 2.5,
    sgstRate: 2.5,
    available: true,
    veg: false,
    description: "Fragrant jeerakasala rice layered with slow-braised spiced chicken and raita.",
  },
  {
    id: "MENUGRA0005",
    categoryId: "cat-starters",
    name: "Truffle Mushroom Soup",
    pricePaise: 18000,
    cgstRate: 6.0,
    sgstRate: 6.0,
    available: true,
    veg: true,
    description: "Velvety wild mushroom veloute finished with herb sourdough croutons.",
  },
  {
    id: "MENUGRA0006",
    categoryId: "cat-beverages",
    name: "Fresh Lime Mint Cooler",
    pricePaise: 9000,
    cgstRate: 2.5,
    sgstRate: 2.5,
    available: false,
    veg: true,
    description: "Chilled sparkling lime with muddled garden mint.",
  },
];

const INVALID_MOCK_CODES = new Set([
  "INVALID",
  "EXPIRED",
  "UNKNOWN",
  "BADHOTEL",
  "BADTABLE",
]);

let mockOrderSequence = 1;
let mockPaymentIntentSequence = 1;
const mockOrdersById = new Map<string, MockOrderRecord>();
const mockIdempotencyCache = new Map<string, CreatePublicOrderResponse>();
const mockPaymentIntentCache = new Map<string, PublicPaymentIntentResponse>();
const mockFeedbackByOrderId = new Map<string, SubmitOrderFeedbackRequest>();
const mockServiceRequestsById = new Map<string, CustomerServiceRequestResponse>();
const mockServiceRequestsBySeat = new Map<string, string[]>();
let mockServiceRequestSequence = 1;

function resolveMockHotel(hotelCode: string): {
  hotelId: string;
  hotelName: string;
  hotelGstin: string;
  hotelAddress: string;
  hotelPhone: string;
} {
  const upper = hotelCode.trim().toUpperCase();
  if (!upper || INVALID_MOCK_CODES.has(upper) || upper.startsWith("BAD")) {
    throw new CustomerApiError({
      code: "NOT_FOUND",
      status: 404,
      serverCode: "HOTEL_OR_TABLE_NOT_FOUND",
      message: `No active dining table found for hotel "${hotelCode}".`,
    });
  }
  return (
    MOCK_HOTEL_NAMES[upper] ?? {
      hotelId: `HTL${upper.slice(0, 8)}`,
      hotelName: `${hotelCode} Kitchen & Dining`,
      hotelGstin: "29URQRH0000A1Z9",
      hotelAddress: "Main Dining Hall",
      hotelPhone: "080-4000-0000",
    }
  );
}

function validateMockTableCode(tableCode: string): string {
  const normalized = tableCode.trim();
  const upper = normalized.toUpperCase();
  if (!normalized || INVALID_MOCK_CODES.has(upper) || upper.startsWith("BAD")) {
    throw new CustomerApiError({
      code: "NOT_FOUND",
      status: 404,
      serverCode: "TABLE_NOT_FOUND",
      message: `Table QR "${tableCode}" is invalid or inactive.`,
    });
  }
  const numericMatch = normalized.match(/^T[-_]?0*(\d+)$/i);
  return numericMatch ? `Table ${numericMatch[1]}` : `Table ${normalized}`;
}

const mockGroupedIntentOrdersById = new Map<
  string,
  { orderIds: string[]; method: "CASH" | "UPI" | "CARD" }
>();

export function resetMockCustomerStore(): void {
  mockOrderSequence = 1;
  mockPaymentIntentSequence = 1;
  mockOrdersById.clear();
  mockIdempotencyCache.clear();
  mockPaymentIntentCache.clear();
  mockGroupedIntentOrdersById.clear();
  mockFeedbackByOrderId.clear();
  mockServiceRequestsById.clear();
  mockServiceRequestsBySeat.clear();
  mockServiceRequestSequence = 1;
  mockSplitSessions.clear();
  mockSplitIdempotency.clear();
  publicRealtimeTokenCache.clear();
  publicRealtimeTokenInFlight.clear();
}

export function setMockOrderPaymentStatus(
  orderId: string,
  paymentStatus: "OPEN" | "PAID",
  paymentMode?: "CASH" | "UPI" | "CARD",
  settledBy?: string,
): PublicOrderTrackingExtended | null {
  const record = mockOrdersById.get(orderId);
  if (!record) return null;
  const now = new Date().toISOString();
  record.data = {
    ...record.data,
    paymentStatus,
    ...(paymentMode ? { paymentMode, paymentMethod: paymentMode } : {}),
    ...(settledBy ? { settledBy } : {}),
    ...(paymentStatus === "PAID"
      ? {
          paidAt: now,
          waiterPaymentMode: null,
          waiterUpiUri: null,
          waiterPaymentAmountPaise: null,
        }
      : {}),
    updatedAt: now,
  };
  return record.data;
}

export function setMockWaiterPaymentSelection(
  orderId: string,
  mode: "CASH" | "UPI" | "CARD" | null,
  upiUri?: string | null,
): PublicOrderTrackingExtended | null {
  const record = mockOrdersById.get(orderId);
  if (!record) return null;
  const now = new Date().toISOString();
  const amountPaise = record.data.totalPaise;
  const resolvedUpi =
    mode === "UPI"
      ? upiUri ??
        `upi://pay?pa=grandhorizon@upi&pn=Grand%20Horizon&am=${(amountPaise / 100).toFixed(2)}&cu=INR`
      : null;
  record.data = {
    ...record.data,
    waiterPaymentMode: mode,
    waiterUpiUri: resolvedUpi,
    waiterPaymentAmountPaise: mode ? amountPaise : null,
    updatedAt: now,
  };
  return record.data;
}

export function advanceMockOrderStatus(
  orderId: string,
  kitchenStatus: PublicOrderStatus,
): PublicOrderTrackingResponse | null {
  const record = mockOrdersById.get(orderId);
  if (!record) return null;
  const now = new Date().toISOString();
  record.data = {
    ...record.data,
    kitchenStatus,
    updatedAt: now,
    kitchenUpdatedAt: now,
  };
  return record.data;
}

// ---------------------------------------------------------------------------
// Public API Client Functions (Shared Contract)
// ---------------------------------------------------------------------------

/**
 * `GET /api/v1/public/h/{hotelCode}/t/{tableCode}/menu`
 */
export async function fetchPublicMenu(
  hotelCode: string,
  tableCode: string,
  signalOrOptions?: AbortSignal | PublicTableRequestOptions,
): Promise<PublicMenuResponse> {
  const cleanHotel = hotelCode.trim();
  const cleanTable = tableCode.trim();
  const { signal, qrToken: explicitQrToken } =
    normalizeRequestOptions(signalOrOptions);
  const qrToken = resolveActiveQrToken(cleanHotel, cleanTable, explicitQrToken);

  if (!cleanHotel || !cleanTable) {
    throw new CustomerApiError({
      code: "BAD_REQUEST",
      status: 400,
      message: "Hotel code and table code are required.",
    });
  }

  try {
    if (isMockApiEnabled()) {
      const hotel = resolveMockHotel(cleanHotel);
      const tableLabel = validateMockTableCode(cleanTable);
      return PublicMenuResponseSchema.parse({
        hotelName: hotel.hotelName,
        hotelCode: cleanHotel,
        tableCode: cleanTable,
        tableLabel,
        categories: MOCK_CATEGORIES,
        items: MOCK_ITEMS,
      });
    }

    if (cleanHotel === CHAIR_ROUTE_SENTINEL) {
      const sessionToken = useSessionStore
        .getState()
        .getChairSessionToken(cleanTable);
      const chairResponse = await publicApiClient.get<Record<string, unknown>>(
        `/public/c/${encodeURIComponent(cleanTable)}/menu`,
        {
          ...(qrToken ? { params: { t: qrToken } } : {}),
          ...(sessionToken
            ? { headers: { "X-Chair-Session": sessionToken } }
            : {}),
          withCredentials: true,
          signal,
        },
      );
      const chairData = chairResponse.data ?? {};
      const chairCode =
        typeof chairData.chairCode === "string"
          ? chairData.chairCode
          : cleanTable;
      return PublicMenuResponseSchema.parse({
        ...chairData,
        tableCode: chairCode,
        tableLabel: `Chair ${chairCode}`,
      });
    }

    const response = await publicApiClient.get<unknown>(
      `/public/h/${encodeURIComponent(cleanHotel)}/t/${encodeURIComponent(cleanTable)}/menu`,
      {
        ...(qrToken ? { params: { qr_token: qrToken } } : {}),
        signal,
      },
    );
    return PublicMenuResponseSchema.parse(response.data);
  } catch (error) {
    throw mapCustomerApiError(error);
  }
}

/**
 * `POST /api/v1/public/c/{chairCode}/service-requests` (chair-level)
 * or `POST /api/v1/public/h/{hotelCode}/t/{tableCode}/service-requests` (legacy table-level)
 * Queues a customer call or bill request for the hotel's waiter team.
 */
export async function createCustomerServiceRequest(
  hotelCode: string,
  tableCode: string,
  payload: CreateCustomerServiceRequest,
  signalOrOptions?: AbortSignal | PublicTableRequestOptions,
): Promise<CustomerServiceRequestResponse> {
  const cleanHotel = hotelCode.trim();
  const cleanTable = tableCode.trim();
  const { signal, qrToken: explicitQrToken } =
    normalizeRequestOptions(signalOrOptions);
  const qrToken = resolveActiveQrToken(cleanHotel, cleanTable, explicitQrToken);
  const isChairRequest = cleanHotel === CHAIR_ROUTE_SENTINEL;

  try {
    const body = CreateCustomerServiceRequestSchema.parse(payload);
    if (isMockApiEnabled()) {
      const seatKey = `${cleanHotel}:${cleanTable.toUpperCase()}`;
      const existingIds = mockServiceRequestsBySeat.get(seatKey) ?? [];
      const existingList = existingIds
        .map((id) => mockServiceRequestsById.get(id))
        .filter((entry): entry is CustomerServiceRequestResponse => Boolean(entry));
      if (body.requestType === "BILL_SETTLEMENT") {
        const openSettlement = existingList.find(
          (entry) => entry.requestType === "BILL_SETTLEMENT" && entry.status === "OPEN",
        );
        if (openSettlement) {
          const updated = { ...openSettlement, message: body.message };
          mockServiceRequestsById.set(updated.id, updated);
          return updated;
        }
      } else {
        const matchingOpen = existingList.find(
          (entry) =>
            entry.requestType === "WAITER_CALL" &&
            entry.status === "OPEN" &&
            entry.message.trim().toLowerCase() === body.message.trim().toLowerCase(),
        );
        if (matchingOpen) {
          return matchingOpen;
        }
      }
      const seq = mockServiceRequestSequence++;
      const created = CustomerServiceRequestResponseSchema.parse({
        id: `call_mock_${Date.now()}_${seq}`,
        tableCode: isChairRequest ? null : cleanTable,
        chairCode: isChairRequest ? cleanTable : null,
        tableLabel: isChairRequest ? `Chair ${cleanTable}` : `Table ${cleanTable}`,
        requestType: body.requestType,
        message: body.message,
        status: "OPEN",
        createdAt: new Date().toISOString(),
      });
      mockServiceRequestsById.set(created.id, created);
      mockServiceRequestsBySeat.set(seatKey, [created.id, ...existingIds]);
      return created;
    }
    const response = await publicApiClient.post<unknown>(
      isChairRequest
        ? `/public/c/${encodeURIComponent(cleanTable)}/service-requests`
        : `/public/h/${encodeURIComponent(cleanHotel)}/t/${encodeURIComponent(cleanTable)}/service-requests`,
      body,
      {
        params: qrToken ? (isChairRequest ? { t: qrToken } : { qr_token: qrToken }) : undefined,
        signal,
      },
    );
    return CustomerServiceRequestResponseSchema.parse(response.data);
  } catch (error) {
    throw mapCustomerApiError(error);
  }
}

export function setMockServiceRequestStatusForTests(
  requestId: string,
  status: "OPEN" | "ATTENDED",
): void {
  const existing = mockServiceRequestsById.get(requestId);
  if (existing) {
    mockServiceRequestsById.set(requestId, { ...existing, status });
  }
}

/**
 * `GET /api/v1/public/c/{chairCode}/service-requests`
 * or `GET /api/v1/public/h/{hotelCode}/t/{tableCode}/service-requests`
 * Lists active session service requests (`OPEN` and `ATTENDED`) until chair vacate.
 */
export async function fetchCustomerServiceRequests(
  hotelCode: string,
  tableCode: string,
  signalOrOptions?: AbortSignal | PublicTableRequestOptions,
): Promise<CustomerServiceRequestResponse[]> {
  const cleanHotel = hotelCode.trim();
  const cleanTable = tableCode.trim();
  const { signal, qrToken: explicitQrToken } =
    normalizeRequestOptions(signalOrOptions);
  const qrToken = resolveActiveQrToken(cleanHotel, cleanTable, explicitQrToken);
  const isChairRequest = cleanHotel === CHAIR_ROUTE_SENTINEL;

  try {
    if (isMockApiEnabled()) {
      const seatKey = `${cleanHotel}:${cleanTable.toUpperCase()}`;
      const ids = mockServiceRequestsBySeat.get(seatKey) ?? [];
      return ids
        .map((id) => mockServiceRequestsById.get(id))
        .filter((entry): entry is CustomerServiceRequestResponse => Boolean(entry));
    }
    const response = await publicApiClient.get<unknown>(
      isChairRequest
        ? `/public/c/${encodeURIComponent(cleanTable)}/service-requests`
        : `/public/h/${encodeURIComponent(cleanHotel)}/t/${encodeURIComponent(cleanTable)}/service-requests`,
      {
        params: qrToken ? (isChairRequest ? { t: qrToken } : { qr_token: qrToken }) : undefined,
        signal,
      },
    );
    return z.array(CustomerServiceRequestResponseSchema).parse(response.data);
  } catch (error) {
    throw mapCustomerApiError(error);
  }
}

export function clearMockServiceRequestsForSeatForTests(
  hotelCode: string,
  tableCode: string,
): void {
  const seatKey = `${hotelCode.trim()}:${tableCode.trim().toUpperCase()}`;
  const ids = mockServiceRequestsBySeat.get(seatKey) ?? [];
  for (const id of ids) {
    mockServiceRequestsById.delete(id);
  }
  mockServiceRequestsBySeat.delete(seatKey);
}

/**
 * `GET /api/v1/public/c/{chairCode}/service-requests/{requestId}`
 * or `GET /api/v1/public/h/{hotelCode}/t/{tableCode}/service-requests/{requestId}`
 */
export async function fetchCustomerServiceRequestStatus(
  hotelCode: string,
  tableCode: string,
  requestId: string,
  signalOrOptions?: AbortSignal | PublicTableRequestOptions,
): Promise<CustomerServiceRequestResponse> {
  const cleanHotel = hotelCode.trim();
  const cleanTable = tableCode.trim();
  const cleanRequestId = requestId.trim();
  const { signal, qrToken: explicitQrToken } =
    normalizeRequestOptions(signalOrOptions);
  const qrToken = resolveActiveQrToken(cleanHotel, cleanTable, explicitQrToken);
  const isChairRequest = cleanHotel === CHAIR_ROUTE_SENTINEL;

  try {
    if (isMockApiEnabled()) {
      const existing = mockServiceRequestsById.get(cleanRequestId);
      if (!existing) {
        throw new CustomerApiError({
          code: "NOT_FOUND",
          status: 404,
          message: "Customer service request was not found.",
        });
      }
      return CustomerServiceRequestResponseSchema.parse(existing);
    }
    const response = await publicApiClient.get<unknown>(
      isChairRequest
        ? `/public/c/${encodeURIComponent(cleanTable)}/service-requests/${encodeURIComponent(cleanRequestId)}`
        : `/public/h/${encodeURIComponent(cleanHotel)}/t/${encodeURIComponent(cleanTable)}/service-requests/${encodeURIComponent(cleanRequestId)}`,
      {
        params: qrToken ? (isChairRequest ? { t: qrToken } : { qr_token: qrToken }) : undefined,
        signal,
      },
    );
    return CustomerServiceRequestResponseSchema.parse(response.data);
  } catch (error) {
    throw mapCustomerApiError(error);
  }
}

/**
 * `POST /api/v1/public/h/{hotelCode}/t/{tableCode}/orders`
 * Sends `Idempotency-Key` header and validates request/response via `@urqr/types`.
 */
export async function createPublicOrder(
  hotelCode: string,
  tableCode: string,
  payload: CreatePublicOrderRequest,
  idempotencyKey = createIdempotencyKey(),
  signalOrOptions?: AbortSignal | PublicTableRequestOptions,
): Promise<CreatePublicOrderResponse> {
  const cleanHotel = hotelCode.trim();
  const cleanTable = tableCode.trim();
  const cleanKey = idempotencyKey.trim() || createIdempotencyKey();
  const { signal, qrToken: explicitQrToken } =
    normalizeRequestOptions(signalOrOptions);
  const qrToken = resolveActiveQrToken(cleanHotel, cleanTable, explicitQrToken);

  try {
    const validatedBody = CreatePublicOrderRequestSchema.parse(payload);

    if (isMockApiEnabled()) {
      const cacheKey = `${cleanHotel}:${cleanTable}:${cleanKey}`;
      const existing = mockIdempotencyCache.get(cacheKey);
      if (existing) {
        return CreatePublicOrderResponseSchema.parse(existing);
      }

      const hotel = resolveMockHotel(cleanHotel);
      const tableLabel = validateMockTableCode(cleanTable);

      let subtotalPaise = 0;
      let cgstPaise = 0;
      let sgstPaise = 0;

      const trackedItems = validatedBody.items.map((line, index) => {
        const menuItem = MOCK_ITEMS.find((item) => item.id === line.menuItemId);
        if (!menuItem) {
          throw new CustomerApiError({
            code: "NOT_FOUND",
            status: 404,
            message: `Menu item "${line.menuItemId}" was not found.`,
          });
        }
        if (!menuItem.available) {
          throw new CustomerApiError({
            code: "CONFLICT",
            status: 409,
            message: `"${menuItem.name}" is currently unavailable.`,
          });
        }

        const addonDeltaPaise = (line.addons ?? []).reduce((sum, rawAddon) => {
          const match = (menuItem.addons ?? []).find(
            (candidate) =>
              candidate.id === rawAddon ||
              candidate.name.toLowerCase() === rawAddon.toLowerCase(),
          );
          return sum + (match?.priceDeltaPaise ?? 0);
        }, 0);
        const lineSubtotal =
          (menuItem.pricePaise + addonDeltaPaise) * line.quantity;
        const lineCgst = computeRatePaise(lineSubtotal, menuItem.cgstRate);
        const lineSgst = computeRatePaise(lineSubtotal, menuItem.sgstRate);

        subtotalPaise += lineSubtotal;
        cgstPaise += lineCgst;
        sgstPaise += lineSgst;

        return {
          id: `ITM-${mockOrderSequence}-${index + 1}`,
          menuItemId: menuItem.id,
          name: menuItem.name,
          quantity: line.quantity,
          unitPricePaise: menuItem.pricePaise,
          lineTotalPaise: lineSubtotal + lineCgst + lineSgst,
          preTaxTotalPaise: lineSubtotal,
          discountPaise: 0,
          cgstPaise: lineCgst,
          sgstPaise: lineSgst,
          vatPaise: 0,
          notes: line.notes ?? null,
          addons: line.addons ?? null,
        };
      });

      const taxPaise = cgstPaise + sgstPaise;
      const totalPaise = subtotalPaise + taxPaise;
      const seq = String(mockOrderSequence).padStart(4, "0");
      mockOrderSequence += 1;

      const orderId = `ORD-PUB-${seq}`;
      const orderNumber = `QR-${seq}`;
      const trackingToken = `trk_${orderId.toLowerCase()}_${Math.random().toString(36).slice(2, 10)}`;
      const createdAt = new Date().toISOString();

      const created: CreatePublicOrderResponse =
        CreatePublicOrderResponseSchema.parse({
          orderId,
          orderNumber,
          trackingToken,
          kitchenStatus: "QUEUED",
          subtotalPaise,
          taxPaise,
          totalPaise,
          createdAt,
        });

      mockIdempotencyCache.set(cacheKey, created);
      mockOrdersById.set(orderId, {
        hotelId: hotel.hotelId,
        hotelName: hotel.hotelName,
        hotelCode: cleanHotel,
        tableCode: cleanTable,
        tableLabel,
        trackingToken,
        data: PublicOrderTrackingExtendedSchema.parse({
          orderId,
          orderNumber,
          hotelName: hotel.hotelName,
          hotelGstin: hotel.hotelGstin,
          hotelAddress: hotel.hotelAddress,
          hotelPhone: hotel.hotelPhone,
          receiptNumber: `REC-${orderNumber}`,
          billNumber: `${hotel.hotelId.slice(0, 4)}/${seq}`,
          paymentStatus: "OPEN",
          paymentMode: null,
          paidAt: null,
          tableCode: cleanTable,
          tableLabel,
          kitchenStatus: "QUEUED",
          items: trackedItems,
          subtotalPaise,
          discountPaise: 0,
          cgstPaise,
          sgstPaise,
          vatPaise: 0,
          taxPaise,
          totalPaise,
          createdAt,
          updatedAt: createdAt,
          kitchenUpdatedAt: null,
        }),
      });

      return created;
    }

    const isChairOrder = cleanHotel === CHAIR_ROUTE_SENTINEL;
    const chairSessionToken = isChairOrder
      ? useSessionStore.getState().getChairSessionToken(cleanTable)
      : null;
    const response = await publicApiClient.post<unknown>(
      isChairOrder
        ? `/public/c/${encodeURIComponent(cleanTable)}/orders`
        : `/public/h/${encodeURIComponent(cleanHotel)}/t/${encodeURIComponent(cleanTable)}/orders`,
      validatedBody,
      {
        ...(qrToken
          ? { params: isChairOrder ? { t: qrToken } : { qr_token: qrToken } }
          : {}),
        ...(isChairOrder ? { withCredentials: true } : {}),
        signal,
        headers: {
          "Idempotency-Key": cleanKey,
          ...(chairSessionToken
            ? { "X-Chair-Session": chairSessionToken }
            : {}),
        },
      },
    );
    const parsed = CreatePublicOrderResponseSchema.parse(response.data);
    if (isChairOrder && parsed.chairSessionToken) {
      useSessionStore
        .getState()
        .setChairSessionToken(cleanTable, parsed.chairSessionToken);
    }
    return parsed;
  } catch (error) {
    throw mapCustomerApiError(error);
  }
}

/**
 * `GET /api/v1/public/orders/{orderId}?token={trackingToken}`
 */
export async function fetchPublicOrder(
  orderId: string,
  trackingToken: string,
  signal?: AbortSignal,
): Promise<PublicOrderTrackingExtended> {
  const cleanOrderId = orderId.trim();
  const cleanToken = trackingToken.trim();

  if (!cleanOrderId || !cleanToken) {
    throw new CustomerApiError({
      code: "FORBIDDEN",
      status: 403,
      message: "Order tracking token is required.",
    });
  }

  try {
    if (isMockApiEnabled()) {
      const record = mockOrdersById.get(cleanOrderId);
      if (!record) {
        throw new CustomerApiError({
          code: "NOT_FOUND",
          status: 404,
          message: `Order "${cleanOrderId}" was not found.`,
        });
      }
      if (record.trackingToken !== cleanToken) {
        throw new CustomerApiError({
          code: "FORBIDDEN",
          status: 403,
          message: "Invalid tracking token for this order.",
        });
      }
      const savedFeedback = mockFeedbackByOrderId.get(cleanOrderId);
      return PublicOrderTrackingExtendedSchema.parse({
        ...record.data,
        ...(savedFeedback
          ? {
              feedbackRating: savedFeedback.rating,
              feedbackTags: savedFeedback.tags ?? [],
            }
          : {}),
      });
    }

    const response = await publicApiClient.get<unknown>(
      `/public/orders/${encodeURIComponent(cleanOrderId)}`,
      {
        params: { token: cleanToken },
        signal,
      },
    );
    const raw =
      response.data && typeof response.data === "object"
        ? (response.data as Record<string, unknown>)
        : {};
    const normalized =
      typeof raw.tableCode === "string"
        ? raw
        : {
            ...raw,
            tableCode:
              typeof raw.chairCode === "string" && raw.chairCode.trim()
                ? raw.chairCode.trim()
                : (useSessionStore.getState().chairCode ?? "CHAIR"),
            tableLabel:
              typeof raw.tableLabel === "string" && raw.tableLabel.trim()
                ? raw.tableLabel
                : typeof raw.chairCode === "string" && raw.chairCode.trim()
                  ? `Chair ${raw.chairCode.trim()}`
                  : (useSessionStore.getState().tableLabel ?? undefined),
          };
    return PublicOrderTrackingExtendedSchema.parse(normalized);
  } catch (error) {
    throw mapCustomerApiError(error);
  }
}

/**
 * `POST /api/v1/public/orders/{orderId}/payment-intent`
 * Initiates a UPI or Card payment intent with stable idempotency deduplication.
 */
export async function createPublicPaymentIntent(
  orderId: string,
  trackingToken: string,
  payload: CreatePublicPaymentIntentRequest,
  idempotencyKey = createIdempotencyKey(),
  signal?: AbortSignal,
): Promise<PublicPaymentIntentResponse> {
  const cleanOrderId = orderId.trim();
  const cleanToken = trackingToken.trim();
  const cleanKey = idempotencyKey.trim() || createIdempotencyKey();

  if (!cleanOrderId || !cleanToken) {
    throw new CustomerApiError({
      code: "FORBIDDEN",
      status: 403,
      message: "Order tracking token is required to start payment.",
    });
  }

  try {
    const validatedBody = CreatePublicPaymentIntentRequestSchema.parse(payload);

    if (isMockApiEnabled()) {
      const record = mockOrdersById.get(cleanOrderId);
      if (!record) {
        throw new CustomerApiError({
          code: "NOT_FOUND",
          status: 404,
          message: `Order "${cleanOrderId}" was not found.`,
        });
      }
      if (record.trackingToken !== cleanToken) {
        throw new CustomerApiError({
          code: "FORBIDDEN",
          status: 403,
          message: "Invalid tracking token for this payment.",
        });
      }
      if (record.data.kitchenStatus === "CANCELLED") {
        throw new CustomerApiError({
          code: "CONFLICT",
          status: 409,
          serverCode: "ORDER_CANCELLED",
          message: "Cancelled orders cannot be paid online.",
        });
      }

      const cacheKey = `${cleanOrderId}:${validatedBody.method}:${cleanKey}`;
      const cached = mockPaymentIntentCache.get(cacheKey);
      if (cached) {
        return PublicPaymentIntentResponseSchema.parse(cached);
      }

      const seq = String(mockPaymentIntentSequence).padStart(4, "0");
      mockPaymentIntentSequence += 1;
      const intentId = `PAY-INT-${seq}`;
      const amountRupees = (record.data.totalPaise / 100).toFixed(2);
      const upiUri =
        validatedBody.method === "UPI"
          ? `upi://pay?pa=urqr@upi&pn=${encodeURIComponent(record.hotelName)}&tr=${encodeURIComponent(intentId)}&tn=${encodeURIComponent(`Order ${record.data.orderNumber}`)}&am=${amountRupees}&cu=INR`
          : null;

      const created = PublicPaymentIntentResponseSchema.parse({
        intentId,
        orderId: cleanOrderId,
        amountPaise: record.data.totalPaise,
        currency: "INR",
        method: validatedBody.method,
        upiUri,
        status: "PENDING",
      });

      mockPaymentIntentCache.set(cacheKey, created);
      record.data = {
        ...record.data,
        paymentMode: validatedBody.method,
      };
      return created;
    }

    const response = await publicApiClient.post<unknown>(
      `/public/orders/${encodeURIComponent(cleanOrderId)}/payment-intent`,
      validatedBody,
      {
        params: { token: cleanToken },
        signal,
        headers: {
          "Idempotency-Key": cleanKey,
        },
      },
    );
    return PublicPaymentIntentResponseSchema.parse(response.data);
  } catch (error) {
    throw mapCustomerApiError(error);
  }
}

/**
 * `POST /api/v1/public/orders/group-payment-intent`
 */
export async function createGroupedPublicPaymentIntent(
  orders: Array<{ orderId: string; trackingToken: string }>,
  method: "CASH" | "UPI" | "CARD",
  idempotencyKey = createIdempotencyKey(),
): Promise<GroupPaymentIntentResponse> {
  try {
    if (orders.length < 2 || orders.length > 20 ||
        orders.some((order) => !order.orderId.trim() || !order.trackingToken.trim())) {
      throw new CustomerApiError({
        code: "BAD_REQUEST",
        status: 400,
        message: "Select 2 to 20 valid orders with tracking tokens.",
      });
    }

    if (isMockApiEnabled()) {
      const totalPaise = orders.reduce((sum, entry) => {
        const stored = mockOrdersById.get(entry.orderId.trim());
        return sum + (stored?.data.totalPaise ?? 0);
      }, 0);
      const groupIntentId = `gpi_mock_${Date.now()}`;
      mockGroupedIntentOrdersById.set(groupIntentId, {
        orderIds: orders.map((entry) => entry.orderId.trim()),
        method,
      });
      return GroupPaymentIntentResponseSchema.parse({
        intentId: groupIntentId,
        orderIds: orders.map((entry) => entry.orderId.trim()),
        amountPaise: totalPaise,
        currency: "INR",
        method,
        status: method === "CASH" ? "AWAITING_CASH" : "PENDING",
        upiUrl:
          method === "UPI"
            ? `upi://pay?pa=grandhorizon@upi&pn=Grand%20Horizon&am=${(totalPaise / 100).toFixed(2)}&cu=INR`
            : null,
        paymentUrl:
          method === "CARD" ? "https://checkout.example.com/group-card" : null,
      });
    }

    const response = await publicApiClient.post<unknown>(
      "/public/orders/group-payment-intent",
      {
        orders: orders.map((order) => ({
          orderId: order.orderId.trim(),
          token: order.trackingToken.trim(),
        })),
        method,
      },
      {
        headers: {
          "Idempotency-Key": idempotencyKey,
        },
      },
    );

    return GroupPaymentIntentResponseSchema.parse(response.data);
  } catch (error) {
    throw mapCustomerApiError(error);
  }
}

export const DevPaymentOutcomeResponseSchema = z.object({
  intentId: z.string(),
  orderId: z.string(),
  method: z.string(),
  amountPaise: z.number().int().nonnegative(),
  status: z.string(),
  failureReason: z.string().nullable().optional(),
});

export type DevPaymentOutcomeResponse = z.infer<
  typeof DevPaymentOutcomeResponseSchema
>;

/**
 * `POST /api/v1/public/orders/{orderId}/payment-intents/{intentId}/dev-outcome?token={trackingToken}`
 * Sandbox/demo self-pay outcome trigger (only registered in `!prod` backend or mock mode).
 */
export async function applyDevPaymentOutcome(
  orderId: string,
  trackingToken: string,
  intentId: string,
  payload: {
    outcome: "CAPTURED" | "PAYMENT_FAILED" | "CANCELLED";
    failureReason?: string;
    method?: "UPI" | "CARD";
    orderIds?: string[];
  },
  signal?: AbortSignal,
): Promise<DevPaymentOutcomeResponse> {
  const cleanOrderId = orderId.trim();
  const cleanToken = trackingToken.trim();
  const cleanIntentId = intentId.trim();

  if (!cleanOrderId || !cleanToken || !cleanIntentId) {
    throw new CustomerApiError({
      code: "FORBIDDEN",
      status: 403,
      message: "Order tracking token and payment reference are required.",
    });
  }

  try {
    if (isMockApiEnabled()) {
      const primary = mockOrdersById.get(cleanOrderId);
      if (!primary) {
        throw new CustomerApiError({
          code: "NOT_FOUND",
          status: 404,
          message: `Order "${cleanOrderId}" was not found.`,
        });
      }
      if (primary.trackingToken !== cleanToken) {
        throw new CustomerApiError({
          code: "FORBIDDEN",
          status: 403,
          message: "Invalid tracking token for this payment.",
        });
      }

      const grouped = mockGroupedIntentOrdersById.get(cleanIntentId);
      const targetOrderIds = grouped?.orderIds?.length
        ? grouped.orderIds
        : payload.orderIds?.length
          ? payload.orderIds
          : [cleanOrderId];
      const resolvedMethod =
        payload.method ??
        (grouped?.method === "CARD" ? "CARD" : undefined) ??
        (primary.data.paymentMode === "CARD" ? "CARD" : "UPI");

      const totalPaise = targetOrderIds.reduce((sum, id) => {
        const rec = mockOrdersById.get(id);
        return sum + (rec?.data.totalPaise ?? 0);
      }, 0);

      if (payload.outcome === "CAPTURED") {
        for (const id of targetOrderIds) {
          setMockOrderPaymentStatus(id, "PAID", resolvedMethod, "Self Checkout");
        }
      }

      return {
        intentId: cleanIntentId,
        orderId: cleanOrderId,
        method: resolvedMethod,
        amountPaise: totalPaise,
        status: payload.outcome,
        failureReason: payload.failureReason ?? null,
      };
    }

    const response = await publicApiClient.post<unknown>(
      `/public/orders/${encodeURIComponent(cleanOrderId)}/payment-intents/${encodeURIComponent(cleanIntentId)}/dev-outcome`,
      {
        outcome: payload.outcome,
        ...(payload.failureReason ? { failureReason: payload.failureReason } : {}),
      },
      {
        params: { token: cleanToken },
        signal,
      },
    );
    return DevPaymentOutcomeResponseSchema.parse(response.data);
  } catch (error) {
    throw mapCustomerApiError(error);
  }
}

/**
 * `POST /api/v1/public/orders/{orderId}/feedback?token={trackingToken}`
 * Persists 1-5 star guest rating and feedback chips for settled/active orders.
 */
export async function submitOrderFeedback(
  orderId: string,
  trackingToken: string,
  payload: SubmitOrderFeedbackRequest,
  signal?: AbortSignal,
): Promise<SubmitOrderFeedbackResponse> {
  const cleanOrderId = orderId.trim();
  const cleanToken = trackingToken.trim();

  if (!cleanOrderId || !cleanToken) {
    throw new CustomerApiError({
      code: "FORBIDDEN",
      status: 403,
      message: "Order tracking token is required to save feedback.",
    });
  }

  try {
    const validatedBody = SubmitOrderFeedbackRequestSchema.parse(payload);

    if (isMockApiEnabled()) {
      const record = mockOrdersById.get(cleanOrderId);
      if (!record) {
        throw new CustomerApiError({
          code: "NOT_FOUND",
          status: 404,
          message: `Order "${cleanOrderId}" was not found.`,
        });
      }
      if (record.trackingToken !== cleanToken) {
        throw new CustomerApiError({
          code: "FORBIDDEN",
          status: 403,
          message: "Invalid tracking token for feedback submission.",
        });
      }
      mockFeedbackByOrderId.set(cleanOrderId, validatedBody);
      record.data = {
        ...record.data,
        feedbackRating: validatedBody.rating,
        feedbackTags: validatedBody.tags ?? [],
        feedbackCreatedAt: new Date().toISOString(),
      };
      return SubmitOrderFeedbackResponseSchema.parse({
        saved: true,
        orderId: cleanOrderId,
        rating: validatedBody.rating,
        tags: validatedBody.tags,
      });
    }

    const response = await publicApiClient.post<unknown>(
      `/public/orders/${encodeURIComponent(cleanOrderId)}/feedback`,
      validatedBody,
      {
        params: { token: cleanToken },
        signal,
      },
    );
    return SubmitOrderFeedbackResponseSchema.parse(response.data);
  } catch (error) {
    throw mapCustomerApiError(error);
  }
}

const REALTIME_TOKEN_CACHE_TTL_MS = 45_000;
const REALTIME_TOKEN_EXPIRY_BUFFER_MS = 15_000;
const publicRealtimeTokenCache = new Map<
  string,
  { response: PublicRealtimeTokenResponse; cachedAt: number }
>();
const publicRealtimeTokenInFlight = new Map<
  string,
  Promise<PublicRealtimeTokenResponse>
>();

/**
 * `POST /api/v1/public/realtime/token`
 * Returns a read-only Centrifugo token scoped strictly to `hotel:{hotelId}:order:{orderId}`.
 */
export async function fetchPublicRealtimeToken(
  orderId: string,
  trackingToken: string,
  signal?: AbortSignal,
): Promise<PublicRealtimeTokenResponse> {
  try {
    const body = PublicRealtimeTokenRequestSchema.parse({
      orderId: orderId.trim(),
      trackingToken: trackingToken.trim(),
    });
    const cacheKey = `${body.orderId}:${body.trackingToken}`;
    const now = Date.now();
    const cached = publicRealtimeTokenCache.get(cacheKey);
    if (cached) {
      const expiresAtMs = Date.parse(cached.response.expiresAt);
      const isWithinTtl = now - cached.cachedAt < REALTIME_TOKEN_CACHE_TTL_MS;
      const isBeforeExpiry =
        !Number.isFinite(expiresAtMs) ||
        now + REALTIME_TOKEN_EXPIRY_BUFFER_MS < expiresAtMs;
      if (isWithinTtl && isBeforeExpiry) {
        return cached.response;
      }
      publicRealtimeTokenCache.delete(cacheKey);
    }

    if (isMockApiEnabled()) {
      const record = mockOrdersById.get(body.orderId);
      if (!record) {
        throw new CustomerApiError({
          code: "NOT_FOUND",
          status: 404,
          message: `Order "${body.orderId}" was not found.`,
        });
      }
      if (record.trackingToken !== body.trackingToken) {
        throw new CustomerApiError({
          code: "FORBIDDEN",
          status: 403,
          message: "Invalid tracking token for realtime updates.",
        });
      }

      return PublicRealtimeTokenResponseSchema.parse({
        connectionToken: `mock-conn-${body.orderId}`,
        subscriptionToken: `mock-sub-${body.orderId}`,
        channel: `hotel:${record.hotelId}:order:${body.orderId}`,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      });
    }

    const existingPromise = publicRealtimeTokenInFlight.get(cacheKey);
    if (existingPromise) {
      return await existingPromise;
    }

    const requestPromise = (async () => {
      try {
        const response = await publicApiClient.post<unknown>(
          "/public/realtime/token",
          body,
          { signal },
        );
        const parsed = PublicRealtimeTokenResponseSchema.parse(response.data);
        publicRealtimeTokenCache.set(cacheKey, {
          response: parsed,
          cachedAt: Date.now(),
        });
        return parsed;
      } finally {
        publicRealtimeTokenInFlight.delete(cacheKey);
      }
    })();

    publicRealtimeTokenInFlight.set(cacheKey, requestPromise);
    return await requestPromise;
  } catch (error) {
    throw mapCustomerApiError(error);
  }
}

const ActiveChairOrderSummarySchema = z.object({
  orderId: z.string(),
  orderNumber: z.string(),
  orderSource: z.string(),
  status: z.string(),
  kitchenStatus: z.string(),
  paymentStatus: z.string(),
  createdAt: z.string(),
  trackingToken: z.string().nullable().optional(),
});

const ActiveChairOrdersResponseSchema = z.object({
  hotelCode: z.string(),
  chairCode: z.string(),
  orders: z.array(ActiveChairOrderSummarySchema),
});

export type ActiveChairOrderSummary = z.infer<
  typeof ActiveChairOrderSummarySchema
>;
export type ActiveChairOrdersResponse = z.infer<
  typeof ActiveChairOrdersResponseSchema
>;

/**
 * `GET /api/v1/public/c/{chairCode}/active-orders`
 * Discovers active customer & waiter-placed orders for a chair so waiter-added items
 * automatically appear in the customer's tracking view and combined bill.
 */
export async function fetchPublicChairActiveOrders(
  chairCode: string,
  signal?: AbortSignal,
  explicitQrToken?: string,
): Promise<ActiveChairOrdersResponse> {
  try {
    const cleanChair = chairCode.trim();
    if (isMockApiEnabled()) {
      const orders: ActiveChairOrderSummary[] = [];
      for (const record of mockOrdersById.values()) {
        if (
          record.tableCode === cleanChair &&
          (record.orderSource === "WAITER" || record.orderSource === "POS") &&
          record.data.kitchenStatus !== "CANCELLED"
        ) {
          orders.push({
            orderId: record.data.orderId,
            orderNumber: record.data.orderNumber,
            orderSource: record.orderSource,
            status: record.data.status ?? record.data.kitchenStatus,
            kitchenStatus: record.data.kitchenStatus,
            paymentStatus: record.data.paymentStatus ?? "UNPAID",
            createdAt: record.data.createdAt,
            trackingToken: record.trackingToken,
          });
        }
      }
      return {
        hotelCode: CHAIR_ROUTE_SENTINEL,
        chairCode: cleanChair,
        orders,
      };
    }

    const qrSecret = resolveActiveQrToken(
      CHAIR_ROUTE_SENTINEL,
      cleanChair,
      explicitQrToken,
    );
    const sessionToken = useSessionStore
      .getState()
      .getChairSessionToken(cleanChair);
    const response = await publicApiClient.get<unknown>(
      `/public/c/${encodeURIComponent(cleanChair)}/active-orders`,
      {
        signal,
        withCredentials: true,
        ...(qrSecret ? { params: { t: qrSecret } } : {}),
        ...(sessionToken
          ? { headers: { "X-Chair-Session": sessionToken } }
          : {}),
      },
    );
    return ActiveChairOrdersResponseSchema.parse(response.data);
  } catch (error) {
    throw mapCustomerApiError(error);
  }
}

/**
 * `GET /api/v1/public/orders/{orderId}/chair-orders?token={trackingToken}`
 * Discovers active chair siblings using an already-verified order tracking token,
 * ensuring waiter-added rounds always appear even after page reloads or cookie/qrToken gaps.
 */
export async function fetchPublicChairOrdersByOrder(
  orderId: string,
  trackingToken: string,
  signal?: AbortSignal,
): Promise<ActiveChairOrdersResponse> {
  try {
    const cleanOrderId = orderId.trim();
    const cleanToken = trackingToken.trim();
    if (!cleanOrderId || !cleanToken) {
      return { hotelCode: CHAIR_ROUTE_SENTINEL, chairCode: "", orders: [] };
    }
    if (isMockApiEnabled()) {
      const seed = mockOrdersById.get(cleanOrderId);
      const cleanChair = seed?.tableCode?.trim() ?? "";
      if (!cleanChair) {
        return { hotelCode: CHAIR_ROUTE_SENTINEL, chairCode: "", orders: [] };
      }
      return fetchPublicChairActiveOrders(cleanChair, signal);
    }

    const response = await publicApiClient.get<unknown>(
      `/public/orders/${encodeURIComponent(cleanOrderId)}/chair-orders`,
      {
        signal,
        params: { token: cleanToken },
      },
    );
    return ActiveChairOrdersResponseSchema.parse(response.data);
  } catch (error) {
    throw mapCustomerApiError(error);
  }
}

export function seedMockWaiterChairOrderForTests(params: {
  chairCode: string;
  orderId?: string;
  orderNumber?: string;
  trackingToken?: string;
  items: Array<{
    menuItemId: string;
    name: string;
    quantity: number;
    pricePaise: number;
    kitchenStatus?: "QUEUED" | "PREPARING" | "READY" | "SERVED";
  }>;
}): { orderId: string; orderNumber: string; trackingToken: string } {
  const hotel = MOCK_HOTEL_NAMES.GRANDHORIZON;
  const orderId = params.orderId ?? `ORD-WAITER-${mockOrdersById.size + 1}`;
  const orderNumber = params.orderNumber ?? `ORD-${orderId}`;
  const trackingToken = params.trackingToken ?? `waiter-tok-${orderId}`;
  const nowIso = new Date().toISOString();

  let subtotalPaise = 0;
  let cgstPaise = 0;
  let sgstPaise = 0;
  const trackedItems = params.items.map((entry, idx) => {
    const gross = entry.pricePaise * entry.quantity;
    const cgst = Math.round(gross * 0.025);
    const sgst = Math.round(gross * 0.025);
    subtotalPaise += gross;
    cgstPaise += cgst;
    sgstPaise += sgst;
    return {
      id: `${orderId}-item-${idx + 1}`,
      menuItemId: entry.menuItemId,
      name: entry.name,
      quantity: entry.quantity,
      unitPricePaise: entry.pricePaise,
      lineTotalPaise: gross,
      kitchenStatus: entry.kitchenStatus ?? ("QUEUED" as const),
      kitchenUpdatedAt: nowIso,
    };
  });
  const taxPaise = cgstPaise + sgstPaise;
  const totalPaise = subtotalPaise + taxPaise;

  mockOrdersById.set(orderId, {
    hotelId: hotel.hotelId,
    hotelName: hotel.hotelName,
    hotelCode: CHAIR_ROUTE_SENTINEL,
    tableCode: params.chairCode.trim(),
    tableLabel: `Chair ${params.chairCode.trim()}`,
    trackingToken,
    orderSource: "WAITER",
    data: {
      orderId,
      orderNumber,
      status: "QUEUED",
      kitchenStatus: "QUEUED",
      paymentStatus: "UNPAID",
      hotelName: hotel.hotelName,
      hotelGstin: hotel.hotelGstin,
      hotelAddress: hotel.hotelAddress,
      hotelPhone: hotel.hotelPhone,
      tableCode: params.chairCode.trim(),
      tableLabel: `Chair ${params.chairCode.trim()}`,
      chairCode: params.chairCode.trim(),
      subtotalPaise,
      cgstPaise,
      sgstPaise,
      taxPaise,
      discountPaise: 0,
      totalPaise,
      createdAt: nowIso,
      updatedAt: nowIso,
      kitchenUpdatedAt: nowIso,
      items: trackedItems,
    },
  });

  return { orderId, orderNumber, trackingToken };
}

// =============================================================================
// Chair-Level Split Bill APIs (Scenarios 1.1–1.27)
// =============================================================================

export interface CreateChairSplitSharePayload {
  splitMode: ChairSplitMode;
  method: "UPI" | "CARD" | "CASH";
  totalShares?: number;
  customAmountPaise?: number;
  loyaltyAppliedPaise?: number;
  payAllRemaining?: boolean;
  acknowledgeHeldItems?: boolean;
  units?: Array<{ orderItemId: string; unitIndex: number }>;
}

interface MockSplitSessionState {
  splitSessionId: string;
  chairCode: string;
  splitEnabled: boolean;
  splitMode: ChairSplitMode;
  modeLocked: boolean;
  totalShares: number;
  overpaidCreditPaise: number;
  splitJoinToken: string;
  claimedUnits: Map<string, { intentId: string; status: "CLAIMED" | "PAID"; expiresAt: string }>;
  shares: Array<{
    intentId: string;
    shareIndex: number;
    totalShares: number;
    splitMode: ChairSplitMode;
    method: string;
    amountPaise: number;
    loyaltyAppliedPaise: number;
    status: string;
    refundStatus: string | null;
    expiresAt: string;
    paymentUrl: string | null;
    upiUrl: string | null;
    orderIds: string[];
  }>;
}

const mockSplitSessions = new Map<string, MockSplitSessionState>();
const mockSplitIdempotency = new Map<string, ChairSplitSharePaymentResponse>();

function resolveMockChairOrders(chairCode: string) {
  const normalized = chairCode.trim().toUpperCase();
  const list: MockOrderRecord[] = [];
  for (const stored of mockOrdersById.values()) {
    if ((stored.tableCode || "").trim().toUpperCase() === normalized && stored.data.kitchenStatus !== "CANCELLED") {
      list.push(stored);
    }
  }
  return list;
}

function getOrCreateMockSplitSession(chairCode: string): MockSplitSessionState {
  const key = chairCode.trim().toUpperCase();
  let session = mockSplitSessions.get(key);
  if (!session) {
    session = {
      splitSessionId: `css_mock_${key}_${mockSplitSessions.size + 1}`,
      chairCode: key,
      splitEnabled: true,
      splitMode: "FULL",
      modeLocked: false,
      totalShares: 2,
      overpaidCreditPaise: 0,
      splitJoinToken: `st_mock_${key}`,
      claimedUnits: new Map(),
      shares: [],
    };
    mockSplitSessions.set(key, session);
  }
  return session;
}

function buildMockSplitState(chairCode: string, payOnly = false): ChairSplitBillStateResponse {
  const session = getOrCreateMockSplitSession(chairCode);
  const orders = resolveMockChairOrders(chairCode);
  const nowMs = Date.now();
  // Expire elapsed mock pending claims cleanly
  for (const share of session.shares) {
    if (share.status === "PENDING" && new Date(share.expiresAt).getTime() <= nowMs) {
      share.status = "EXPIRED";
      for (const [unitKey, claim] of session.claimedUnits.entries()) {
        if (claim.intentId === share.intentId && claim.status === "CLAIMED") {
          session.claimedUnits.delete(unitKey);
        }
      }
    }
  }

  const grandTotalPaise = orders.reduce((s, o) => s + o.data.totalPaise, 0);
  const paidShares = session.shares.filter((sh) => sh.status === "CAPTURED" || sh.status === "CASH_CONFIRMED");
  const directPaid = orders.reduce((s, o) => (isOrderSettledPaid(o.data) ? s + o.data.totalPaise : s), 0);
  const splitPaid = paidShares.reduce((s, sh) => s + sh.amountPaise + sh.loyaltyAppliedPaise, 0);
  const paidPaise = Math.min(grandTotalPaise, Math.max(directPaid, splitPaid));
  const remainingDuePaise = Math.max(0, grandTotalPaise - paidPaise);
  const pendingOnlinePaise = session.shares
    .filter((sh) => sh.status === "PENDING")
    .reduce((s, sh) => s + sh.amountPaise, 0);
  const pendingCashPaise = session.shares
    .filter((sh) => sh.status === "AWAITING_CASH")
    .reduce((s, sh) => s + sh.amountPaise, 0);
  const availableToReservePaise = Math.max(0, remainingDuePaise - pendingOnlinePaise - pendingCashPaise);
  const activePendingCount = session.shares.filter((sh) => sh.status === "PENDING" || sh.status === "AWAITING_CASH").length;
  const remSlots = Math.max(1, session.totalShares - paidShares.length - activePendingCount);
  const suggestedEqualSharePaise =
    availableToReservePaise <= 0
      ? 0
      : remSlots <= 1
        ? availableToReservePaise
        : Math.max(1, Math.floor(availableToReservePaise / remSlots));

  const units: ChairSplitBillStateResponse["units"] = [];
  for (const stored of orders) {
    stored.data.items.forEach((item, idx) => {
      if (item.kitchenStatus === "CANCELLED") return;
      const itemId = item.id ?? `${stored.data.orderId}-item-${idx + 1}`;
      const qty = Math.max(1, item.quantity);
      const itemGrossTotal = item.lineTotalPaise;
      const itemPreTax = item.preTaxTotalPaise ?? item.lineTotalPaise;
      const itemCgst = item.cgstPaise ?? 0;
      const itemSgst = item.sgstPaise ?? 0;
      const baseUnit = Math.floor(itemGrossTotal / qty);
      const remUnit = itemGrossTotal % qty;
      for (let u = 1; u <= qty; u++) {
        const unitKey = `${itemId}#${u}`;
        const claim = session.claimedUnits.get(unitKey);
        units.push({
          orderId: stored.data.orderId,
          orderNumber: stored.data.orderNumber,
          orderItemId: itemId,
          menuItemId: item.menuItemId,
          name: item.name,
          unitIndex: u,
          totalQuantity: qty,
          addons: item.addons ?? [],
          unitTotalPaise: baseUnit + (u === qty ? remUnit : 0),
          unitPreTaxPaise: Math.floor(itemPreTax / qty),
          unitDiscountPaise: Math.floor((item.discountPaise ?? 0) / qty),
          unitCgstPaise: Math.floor(itemCgst / qty),
          unitSgstPaise: Math.floor(itemSgst / qty),
          unitVatPaise: Math.floor((item.vatPaise ?? 0) / qty),
          claimStatus: claim ? claim.status : "AVAILABLE",
          claimedByIntentId: claim ? claim.intentId : null,
          claimExpiresAt: claim ? claim.expiresAt : null,
        });
      }
    });
  }

  return ChairSplitBillStateSchema.parse({
    splitSessionId: session.splitSessionId,
    chairCode: session.chairCode,
    splitEnabled: session.splitEnabled,
    payOnly,
    splitMode: session.splitMode,
    modeLocked: session.modeLocked,
    totalShares: session.totalShares,
    paidSharesCount: paidShares.length,
    grandTotalPaise,
    paidPaise,
    writeOffPaise: 0,
    remainingDuePaise,
    availableToReservePaise,
    pendingOnlinePaise,
    pendingCashPaise,
    suggestedEqualSharePaise,
    overpaidCreditPaise: session.overpaidCreditPaise,
    heldItemCount: 0,
    splitJoinToken: session.splitJoinToken,
    orders: orders.map((o) => ({
      orderId: o.data.orderId,
      orderNumber: o.data.orderNumber,
      kitchenStatus: o.data.kitchenStatus,
      paymentStatus: isOrderSettledPaid(o.data) ? "PAID" : paidPaise > 0 ? "PARTIAL" : "UNPAID",
      grandTotalPaise: o.data.totalPaise,
      paidPaise: isOrderSettledPaid(o.data) ? o.data.totalPaise : 0,
      writeOffPaise: 0,
    })),
    units,
    shares: session.shares.map((s) => ({
      intentId: s.intentId,
      shareIndex: s.shareIndex,
      totalShares: s.totalShares,
      splitMode: s.splitMode,
      method: s.method,
      amountPaise: s.amountPaise,
      loyaltyAppliedPaise: s.loyaltyAppliedPaise,
      status: s.status,
      refundStatus: s.refundStatus,
      expiresAt: s.expiresAt,
      paymentUrl: s.paymentUrl,
      upiUrl: s.upiUrl,
    })),
  });
}

export async function fetchChairSplitAccess(
  chairCode: string,
  qrToken?: string | null,
  signal?: AbortSignal,
): Promise<ChairSplitAccessResponse> {
  const cleanChair = chairCode.trim().toUpperCase();
  if (isMockApiEnabled()) {
    const orders = resolveMockChairOrders(cleanChair);
    const grandTotalPaise = orders.reduce((s, o) => s + o.data.totalPaise, 0);
    const session = getOrCreateMockSplitSession(cleanChair);
    return ChairSplitAccessSchema.parse({
      chairCode: cleanChair,
      splitAvailable: orders.length > 0 && grandTotalPaise > 0,
      splitJoinToken: session.splitJoinToken,
      remainingDuePaise: grandTotalPaise,
      grandTotalPaise,
    });
  }
  try {
    const response = await publicApiClient.get<unknown>(
      `/public/c/${encodeURIComponent(cleanChair)}/split-access`,
      { signal, params: qrToken ? { t: qrToken } : undefined },
    );
    return ChairSplitAccessSchema.parse(response.data);
  } catch (error) {
    throw mapCustomerApiError(error);
  }
}

export async function fetchChairSplitState(
  params: {
    chairCode?: string | null;
    qrToken?: string | null;
    chairSessionToken?: string | null;
    splitJoinToken?: string | null;
    orderId?: string | null;
    trackingToken?: string | null;
  },
  signal?: AbortSignal,
): Promise<ChairSplitBillStateResponse> {
  if (isMockApiEnabled()) {
    const code = params.chairCode || "CH01";
    return buildMockSplitState(code, Boolean(params.splitJoinToken && !params.chairSessionToken));
  }
  try {
    const cleanOrderId = params.orderId?.trim() ?? "";
    const cleanTracking = params.trackingToken?.trim() ?? "";
    if (cleanOrderId && cleanTracking && !params.splitJoinToken) {
      const response = await publicApiClient.get<unknown>(
        `/public/orders/${encodeURIComponent(cleanOrderId)}/split-bill`,
        {
          signal,
          params: { token: cleanTracking },
        },
      );
      return ChairSplitBillStateSchema.parse(response.data);
    }
    const cleanChair = params.chairCode?.trim();
    if (cleanChair && (params.qrToken || params.splitJoinToken)) {
      const response = await publicApiClient.get<unknown>(
        `/public/c/${encodeURIComponent(cleanChair)}/split-bill`,
        {
          signal,
          params: {
            ...(params.qrToken ? { t: params.qrToken } : {}),
            ...(params.splitJoinToken ? { st: params.splitJoinToken } : {}),
          },
          headers: params.chairSessionToken
            ? { "X-Chair-Session": params.chairSessionToken }
            : undefined,
        },
      );
      return ChairSplitBillStateSchema.parse(response.data);
    }
    const response = await publicApiClient.get<unknown>(
      `/public/orders/${encodeURIComponent(cleanOrderId)}/split-bill`,
      {
        signal,
        params: {
          token: cleanTracking,
          ...(params.splitJoinToken ? { st: params.splitJoinToken } : {}),
        },
      },
    );
    return ChairSplitBillStateSchema.parse(response.data);
  } catch (error) {
    throw mapCustomerApiError(error);
  }
}

export async function updateChairSplitConfig(params: {
  chairCode: string;
  qrToken?: string | null;
  chairSessionToken?: string | null;
  splitJoinToken?: string | null;
  orderId?: string | null;
  trackingToken?: string | null;
  splitMode: ChairSplitMode;
  totalShares?: number;
}): Promise<ChairSplitBillStateResponse> {
  const cleanChair = params.chairCode.trim();
  if (isMockApiEnabled()) {
    const session = getOrCreateMockSplitSession(cleanChair);
    if (session.modeLocked && session.splitMode !== params.splitMode) {
      throw new CustomerApiError({
        code: "CONFLICT",
        status: 409,
        message: `Split mode is locked to ${session.splitMode}`,
      });
    }
    session.splitMode = params.splitMode;
    if (params.totalShares !== undefined) session.totalShares = params.totalShares;
    return buildMockSplitState(cleanChair, Boolean(params.splitJoinToken && !params.chairSessionToken));
  }
  try {
    const cleanOrderId = params.orderId?.trim() ?? "";
    const cleanTracking = params.trackingToken?.trim() ?? "";
    const useOrderEndpoint = Boolean(cleanOrderId && cleanTracking && !params.splitJoinToken && !params.qrToken);
    const url = useOrderEndpoint
      ? `/public/orders/${encodeURIComponent(cleanOrderId)}/split-bill/config`
      : `/public/c/${encodeURIComponent(cleanChair)}/split-bill/config`;
    const response = await publicApiClient.post<unknown>(
      url,
      {
        splitMode: params.splitMode,
        ...(params.totalShares !== undefined ? { totalShares: params.totalShares } : {}),
      },
      {
        params: useOrderEndpoint
          ? { token: cleanTracking }
          : {
              ...(params.qrToken ? { t: params.qrToken } : {}),
              ...(params.splitJoinToken ? { st: params.splitJoinToken } : {}),
            },
        headers:
          !useOrderEndpoint && params.chairSessionToken
            ? { "X-Chair-Session": params.chairSessionToken }
            : undefined,
      },
    );
    return ChairSplitBillStateSchema.parse(response.data);
  } catch (error) {
    throw mapCustomerApiError(error);
  }
}

export async function createChairSplitShare(params: {
  chairCode?: string | null;
  qrToken?: string | null;
  chairSessionToken?: string | null;
  splitJoinToken?: string | null;
  orderId?: string | null;
  trackingToken?: string | null;
  idempotencyKey: string;
  payload: CreateChairSplitSharePayload;
}): Promise<ChairSplitSharePaymentResponse> {
  if (isMockApiEnabled()) {
    const idemReplay = mockSplitIdempotency.get(params.idempotencyKey);
    if (idemReplay) return idemReplay;
    const code = params.chairCode?.trim() || "CH01";
    const state = buildMockSplitState(code);
    const session = getOrCreateMockSplitSession(code);
    if (session.modeLocked && !params.payload.payAllRemaining && session.splitMode !== params.payload.splitMode) {
      throw new CustomerApiError({ code: "CONFLICT", status: 409, message: `Split mode is locked to ${session.splitMode}` });
    }
    let shareGross = state.suggestedEqualSharePaise;
    if (params.payload.payAllRemaining) {
      shareGross = state.availableToReservePaise;
    } else if (params.payload.splitMode === "ITEM_UNIT") {
      const wanted = params.payload.units ?? [];
      for (const u of wanted) {
        const unitKey = `${u.orderItemId}#${u.unitIndex}`;
        const existingClaim = session.claimedUnits.get(unitKey);
        if (existingClaim) {
          throw new CustomerApiError({ code: "CONFLICT", status: 409, message: "Selected dish unit was already claimed or paid" });
        }
      }
      shareGross = wanted.reduce((sum, u) => {
        const match = state.units.find((x) => x.orderItemId === u.orderItemId && x.unitIndex === u.unitIndex);
        return sum + (match?.unitTotalPaise ?? 0);
      }, 0);
      shareGross = Math.min(shareGross, state.availableToReservePaise);
    } else if (params.payload.splitMode === "CUSTOM") {
      const reqCustom = params.payload.customAmountPaise ?? 0;
      if (reqCustom > state.availableToReservePaise) {
        throw new CustomerApiError({ code: "CONFLICT", status: 409, message: "Custom amount exceeds available unpaid chair balance" });
      }
      shareGross = reqCustom;
    }
    const loyalty = params.payload.loyaltyAppliedPaise ?? 0;
    const net = Math.max(0, shareGross - loyalty);
    if (net > 0 && net < 100 && params.payload.method !== "CASH") {
      throw new CustomerApiError({ code: "BAD_REQUEST", status: 400, message: "Online UPI/Card split share must be at least ₹1.00" });
    }
    const intentId = `gpi_mock_${session.shares.length + 1}_${Date.now()}`;
    const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
    const effectiveMode = params.payload.payAllRemaining ? "CUSTOM" : params.payload.splitMode;
    const effectiveMethod = net === 0 ? "ZERO" : params.payload.method;
    const shareIndex = session.shares.filter((s) => s.status !== "EXPIRED" && s.status !== "CANCELLED").length + 1;
    session.splitMode = effectiveMode;
    if (net === 0) session.modeLocked = true;
    const orderIds = state.orders.map((o) => o.orderId);
    const upiUrl = effectiveMethod === "UPI" ? `upi://pay?pa=urqr@upi&am=${(net / 100).toFixed(2)}&cu=INR&tn=${intentId}` : null;
    session.shares.push({
      intentId,
      shareIndex,
      totalShares: params.payload.totalShares ?? session.totalShares,
      splitMode: effectiveMode,
      method: effectiveMethod,
      amountPaise: net,
      loyaltyAppliedPaise: loyalty,
      status: net === 0 ? "CAPTURED" : effectiveMethod === "CASH" ? "AWAITING_CASH" : "PENDING",
      refundStatus: null,
      expiresAt,
      paymentUrl: effectiveMethod === "CARD" ? `https://checkout.mock.invalid/${intentId}` : null,
      upiUrl,
      orderIds,
    });
    if (net === 0) {
      const nextState = buildMockSplitState(code);
      let remainingCaptured = nextState.paidPaise;
      for (const ordId of orderIds) {
        const mockOrd = mockOrdersById.get(ordId);
        if (!mockOrd) continue;
        const alloc = Math.min(mockOrd.data.totalPaise, Math.max(0, remainingCaptured));
        remainingCaptured = Math.max(0, remainingCaptured - alloc);
        const ordDue = Math.max(0, mockOrd.data.totalPaise - alloc);
        mockOrd.data = {
          ...mockOrd.data,
          paidPaise: alloc,
          balanceDuePaise: ordDue,
          paymentStatus:
            nextState.remainingDuePaise <= 0
              ? "PAID"
              : alloc > 0
                ? "PARTIAL"
                : mockOrd.data.paymentStatus,
          ...(nextState.remainingDuePaise <= 0 ? { paymentMethod: effectiveMethod } : {}),
        };
      }
    }
    if (params.payload.splitMode === "ITEM_UNIT") {
      for (const u of params.payload.units ?? []) {
        session.claimedUnits.set(`${u.orderItemId}#${u.unitIndex}`, {
          intentId,
          status: net === 0 ? "PAID" : "CLAIMED",
          expiresAt,
        });
      }
    }
    const result = ChairSplitSharePaymentSchema.parse({
      intentId,
      splitSessionId: session.splitSessionId,
      orderIds,
      splitMode: effectiveMode,
      shareIndex,
      totalShares: params.payload.totalShares ?? session.totalShares,
      amountPaise: net,
      loyaltyAppliedPaise: loyalty,
      currency: "INR",
      method: effectiveMethod,
      status: net === 0 ? "CAPTURED" : effectiveMethod === "CASH" ? "AWAITING_CASH" : "PENDING",
      paymentUrl: effectiveMethod === "CARD" ? `https://checkout.mock.invalid/${intentId}` : null,
      upiUrl,
      providerTransactionId: `mock_tx_${intentId}`,
      expiresAt,
    });
    mockSplitIdempotency.set(params.idempotencyKey, result);
    return result;
  }

  try {
    const cleanOrderId = params.orderId?.trim() ?? "";
    const cleanTracking = params.trackingToken?.trim() ?? "";
    const useOrderEndpoint = Boolean(
      cleanOrderId && cleanTracking && !params.splitJoinToken && !params.qrToken,
    );
    const cleanChair = params.chairCode?.trim();
    const useChairEndpoint = Boolean(
      !useOrderEndpoint && cleanChair && (params.qrToken || params.splitJoinToken),
    );
    const url = useChairEndpoint
      ? `/public/c/${encodeURIComponent(cleanChair!)}/split-bill/shares`
      : `/public/orders/${encodeURIComponent(cleanOrderId)}/split-bill/shares`;
    const response = await publicApiClient.post<unknown>(
      url,
      params.payload,
      {
        params: useChairEndpoint
          ? {
              ...(params.qrToken ? { t: params.qrToken } : {}),
              ...(params.splitJoinToken ? { st: params.splitJoinToken } : {}),
            }
          : {
              token: params.trackingToken ?? "",
              ...(params.splitJoinToken ? { st: params.splitJoinToken } : {}),
            },
        headers: {
          "Idempotency-Key": params.idempotencyKey,
          ...(params.chairSessionToken ? { "X-Chair-Session": params.chairSessionToken } : {}),
        },
      },
    );
    return ChairSplitSharePaymentSchema.parse(response.data);
  } catch (error) {
    throw mapCustomerApiError(error);
  }
}

export async function cancelChairSplitShare(params: {
  chairCode: string;
  intentId: string;
  qrToken?: string | null;
  chairSessionToken?: string | null;
  splitJoinToken?: string | null;
  orderId?: string | null;
  trackingToken?: string | null;
}): Promise<ChairSplitBillStateResponse> {
  const cleanChair = params.chairCode.trim();
  if (isMockApiEnabled()) {
    const session = getOrCreateMockSplitSession(cleanChair);
    const share = session.shares.find((s) => s.intentId === params.intentId);
    if (share && ["PENDING", "PAYMENT_FAILED", "AWAITING_CASH"].includes(share.status)) {
      share.status = "CANCELLED";
      for (const [k, v] of session.claimedUnits.entries()) {
        if (v.intentId === params.intentId && v.status === "CLAIMED") {
          session.claimedUnits.delete(k);
        }
      }
    }
    return buildMockSplitState(cleanChair);
  }
  try {
    const cleanOrderId = params.orderId?.trim() ?? "";
    const cleanTracking = params.trackingToken?.trim() ?? "";
    const useOrderEndpoint = Boolean(cleanOrderId && cleanTracking && !params.splitJoinToken && !params.qrToken);
    const url = useOrderEndpoint
      ? `/public/orders/${encodeURIComponent(cleanOrderId)}/split-bill/shares/${encodeURIComponent(params.intentId)}/cancel`
      : `/public/c/${encodeURIComponent(cleanChair)}/split-bill/shares/${encodeURIComponent(params.intentId)}/cancel`;
    const response = await publicApiClient.post<unknown>(
      url,
      {},
      {
        params: useOrderEndpoint
          ? { token: cleanTracking }
          : {
              ...(params.qrToken ? { t: params.qrToken } : {}),
              ...(params.splitJoinToken ? { st: params.splitJoinToken } : {}),
            },
        headers:
          !useOrderEndpoint && params.chairSessionToken
            ? { "X-Chair-Session": params.chairSessionToken }
            : undefined,
      },
    );
    return ChairSplitBillStateSchema.parse(response.data);
  } catch (error) {
    throw mapCustomerApiError(error);
  }
}

export async function applySplitShareDevOutcome(params: {
  chairCode: string;
  intentId: string;
  qrToken?: string | null;
  chairSessionToken?: string | null;
  splitJoinToken?: string | null;
  orderId: string;
  outcome: "CAPTURED" | "PAYMENT_FAILED" | "CANCELLED";
  failureReason?: string;
}): Promise<DevPaymentOutcomeResponse> {
  const cleanChair = params.chairCode.trim();
  if (isMockApiEnabled()) {
    const session = getOrCreateMockSplitSession(cleanChair);
    const share = session.shares.find((s) => s.intentId === params.intentId);
    if (!share) {
      throw new CustomerApiError({ code: "NOT_FOUND", status: 404, message: "Split share not found" });
    }
    if (params.outcome === "CANCELLED") {
      share.status = "CANCELLED";
      for (const [k, v] of session.claimedUnits.entries()) {
        if (v.intentId === share.intentId && v.status === "CLAIMED") session.claimedUnits.delete(k);
      }
    } else if (params.outcome === "PAYMENT_FAILED") {
      share.status = "PAYMENT_FAILED";
      for (const [k, v] of session.claimedUnits.entries()) {
        if (v.intentId === share.intentId && v.status === "CLAIMED") session.claimedUnits.delete(k);
      }
    } else {
      share.status = "CAPTURED";
      session.modeLocked = true;
      for (const [k, v] of session.claimedUnits.entries()) {
        if (v.intentId === share.intentId) {
          session.claimedUnits.set(k, { ...v, status: "PAID" });
        }
      }
      const nextState = buildMockSplitState(cleanChair);
      let remainingCaptured = nextState.paidPaise;
      for (const ordId of share.orderIds) {
        const mockOrd = mockOrdersById.get(ordId);
        if (!mockOrd) continue;
        const alloc = Math.min(mockOrd.data.totalPaise, Math.max(0, remainingCaptured));
        remainingCaptured = Math.max(0, remainingCaptured - alloc);
        const ordDue = Math.max(0, mockOrd.data.totalPaise - alloc);
        mockOrd.data = {
          ...mockOrd.data,
          paidPaise: alloc,
          balanceDuePaise: ordDue,
          paymentStatus:
            nextState.remainingDuePaise <= 0
              ? "PAID"
              : nextState.paidPaise > 0
                ? "PARTIAL"
                : mockOrd.data.paymentStatus,
          ...(nextState.remainingDuePaise <= 0 ? { paymentMethod: share.method } : {}),
        };
      }
    }
    return {
      intentId: share.intentId,
      orderId: params.orderId,
      method: share.method === "CARD" ? "CARD" : "UPI",
      amountPaise: share.amountPaise,
      status: share.status,
      failureReason: params.failureReason ?? null,
    };
  }
  try {
    const response = await publicApiClient.post<unknown>(
      `/public/c/${encodeURIComponent(cleanChair)}/split-bill/shares/${encodeURIComponent(params.intentId)}/dev-outcome`,
      {
        outcome: params.outcome,
        ...(params.failureReason ? { failureReason: params.failureReason } : {}),
      },
      {
        params: {
          ...(params.qrToken ? { t: params.qrToken } : {}),
          ...(params.splitJoinToken ? { st: params.splitJoinToken } : {}),
        },
        headers: params.chairSessionToken
          ? { "X-Chair-Session": params.chairSessionToken }
          : undefined,
      },
    );
    return response.data as DevPaymentOutcomeResponse;
  } catch (error) {
    throw mapCustomerApiError(error);
  }
}

export function resetMockSplitSessionsForTests(): void {
  mockSplitSessions.clear();
  mockSplitIdempotency.clear();
}
