import axios from "axios";
import { z } from "zod";
import {
  CreatePublicOrderRequestSchema,
  CreatePublicOrderResponseSchema,
  PublicMenuResponseSchema,
  PublicOrderTrackingResponseSchema,
  PublicRealtimeTokenRequestSchema,
  PublicRealtimeTokenResponseSchema,
  type CreatePublicOrderRequest,
  type CreatePublicOrderResponse,
  type PublicMenuResponse,
  type PublicOrderStatus,
  type PublicOrderTrackingResponse,
  type PublicRealtimeTokenResponse,
} from "@urqr/types";
import { computeRatePaise } from "./money";
import { useSessionStore } from "../stores/sessionStore";

export const publicApiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || "/api/v1",
  timeout: 10000,
});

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

export interface CustomerApiErrorDetails {
  code: CustomerApiErrorCode;
  message: string;
  status?: number;
  serverCode?: string;
  cause?: unknown;
}

export class CustomerApiError extends Error {
  readonly code: CustomerApiErrorCode;
  readonly status?: number;
  readonly serverCode?: string;
  override readonly cause?: unknown;

  constructor(details: CustomerApiErrorDetails) {
    super(details.message);
    this.name = "CustomerApiError";
    this.code = details.code;
    this.status = details.status;
    this.serverCode = details.serverCode;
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
  if (envFlag === "true") {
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
    session.hotelCode === hotelCode &&
    session.tableCode === tableCode &&
    session.qrToken?.trim()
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
  return { message, serverCode };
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
    const { message, serverCode } = extractServerPayload(data);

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
        message: message ?? "Too many requests. Please wait a moment.",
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
  data: PublicOrderTrackingResponse;
}

const MOCK_HOTEL_NAMES: Record<string, { hotelId: string; hotelName: string }> = {
  GRANDHORIZON: {
    hotelId: "HTLGRA0001",
    hotelName: "Grand Horizon Hotel & Restaurant",
  },
  HTLGRA0001: {
    hotelId: "HTLGRA0001",
    hotelName: "Grand Horizon Hotel & Restaurant",
  },
  ROYALORCHID: {
    hotelId: "HTLORA0002",
    hotelName: "Royal Orchid Bistro",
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
const mockOrdersById = new Map<string, MockOrderRecord>();
const mockIdempotencyCache = new Map<string, CreatePublicOrderResponse>();

function resolveMockHotel(hotelCode: string): {
  hotelId: string;
  hotelName: string;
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

export function resetMockCustomerStore(): void {
  mockOrderSequence = 1;
  mockOrdersById.clear();
  mockIdempotencyCache.clear();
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

        const lineSubtotal = menuItem.pricePaise * line.quantity;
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
          lineTotalPaise: lineSubtotal,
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
        data: PublicOrderTrackingResponseSchema.parse({
          orderId,
          orderNumber,
          hotelName: hotel.hotelName,
          tableCode: cleanTable,
          tableLabel,
          kitchenStatus: "QUEUED",
          items: trackedItems,
          subtotalPaise,
          cgstPaise,
          sgstPaise,
          taxPaise,
          totalPaise,
          createdAt,
          updatedAt: createdAt,
          kitchenUpdatedAt: null,
        }),
      });

      return created;
    }

    const response = await publicApiClient.post<unknown>(
      `/public/h/${encodeURIComponent(cleanHotel)}/t/${encodeURIComponent(cleanTable)}/orders`,
      validatedBody,
      {
        ...(qrToken ? { params: { qr_token: qrToken } } : {}),
        signal,
        headers: {
          "Idempotency-Key": cleanKey,
        },
      },
    );
    return CreatePublicOrderResponseSchema.parse(response.data);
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
): Promise<PublicOrderTrackingResponse> {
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
      return PublicOrderTrackingResponseSchema.parse(record.data);
    }

    const response = await publicApiClient.get<unknown>(
      `/public/orders/${encodeURIComponent(cleanOrderId)}`,
      {
        params: { token: cleanToken },
        signal,
      },
    );
    return PublicOrderTrackingResponseSchema.parse(response.data);
  } catch (error) {
    throw mapCustomerApiError(error);
  }
}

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

    const response = await publicApiClient.post<unknown>(
      "/public/realtime/token",
      body,
      { signal },
    );
    return PublicRealtimeTokenResponseSchema.parse(response.data);
  } catch (error) {
    throw mapCustomerApiError(error);
  }
}
