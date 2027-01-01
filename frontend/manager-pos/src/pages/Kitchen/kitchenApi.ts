import axios from "axios";
import { z } from "zod";
import { withKitchenClock } from "../../../../packages/ui/kitchenSla";
import {
  KitchenOrderTicketSchema,
  KitchenStationSchema,
  UpdateKitchenStatusSchema,
  type KitchenOrderTicket,
  type KitchenStation,
  type KitchenStatus,
} from "@urqr/types";

import { apiClient } from "../../lib/apiClient";

const KitchenOrdersResponseSchema = z.array(KitchenOrderTicketSchema);

export type KitchenApiErrorCode =
  | "CONFLICT"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION_ERROR"
  | "NETWORK_ERROR"
  | "API_ERROR";

export interface KitchenApiErrorDetails {
  code: KitchenApiErrorCode;
  message: string;
  status?: number;
  serverCode?: string;
  requestId?: string;
  cause?: unknown;
}

/**
 * Typed error raised by `kitchenApi.ts` for HTTP 409/403, network, and Zod validation failures.
 */
export class KitchenApiError extends Error {
  readonly code: KitchenApiErrorCode;
  readonly status?: number;
  readonly serverCode?: string;
  readonly requestId?: string;
  override readonly cause?: unknown;

  constructor(details: KitchenApiErrorDetails) {
    super(details.message);
    this.name = "KitchenApiError";
    this.code = details.code;
    this.status = details.status;
    this.serverCode = details.serverCode;
    this.requestId = details.requestId;
    this.cause = details.cause;
  }
}

export function isKitchenApiError(error: unknown): error is KitchenApiError {
  return error instanceof KitchenApiError;
}

interface HttpErrorPayload {
  message?: string;
  serverCode?: string;
  requestId?: string;
}

function extractHttpErrorPayload(data: unknown): HttpErrorPayload {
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
  const requestId =
    typeof record.requestId === "string" && record.requestId.trim().length > 0
      ? record.requestId.trim()
      : undefined;

  return { message, serverCode, requestId };
}

function extractAxiosLikeResponse(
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

/**
 * Maps Axios, HTTP 409/403, and Zod validation errors into a typed `KitchenApiError`.
 */
export function mapKitchenApiError(error: unknown): KitchenApiError {
  if (error instanceof KitchenApiError) {
    return error;
  }

  if (error instanceof z.ZodError) {
    const firstIssue = error.issues[0];
    const pathLabel = firstIssue?.path?.length ? `${firstIssue.path.join(".")}: ` : "";
    const detail = firstIssue ? `${pathLabel}${firstIssue.message}` : "Invalid kitchen payload";
    return new KitchenApiError({
      code: "VALIDATION_ERROR",
      message: `Kitchen contract validation failed (${detail}).`,
      cause: error,
    });
  }

  const httpResponse = extractAxiosLikeResponse(error);
  if (httpResponse !== undefined) {
    const { status, data } = httpResponse;
    const payload = extractHttpErrorPayload(data);

    if (status === 409) {
      return new KitchenApiError({
        code: "CONFLICT",
        status: 409,
        serverCode: payload.serverCode ?? "CONFLICT",
        requestId: payload.requestId,
        message:
          payload.message ??
          "Order state changed before your update. Please refresh the kitchen board.",
        cause: error,
      });
    }

    if (status === 403) {
      return new KitchenApiError({
        code: "FORBIDDEN",
        status: 403,
        serverCode: payload.serverCode ?? "FORBIDDEN",
        requestId: payload.requestId,
        message:
          payload.message ??
          "You do not have permission to access or update kitchen orders.",
        cause: error,
      });
    }

    if (status === 404) {
      return new KitchenApiError({
        code: "NOT_FOUND",
        status: 404,
        serverCode: payload.serverCode ?? "NOT_FOUND",
        requestId: payload.requestId,
        message: payload.message ?? "Kitchen order was not found.",
        cause: error,
      });
    }

    if (typeof status === "number") {
      return new KitchenApiError({
        code: "API_ERROR",
        status,
        serverCode: payload.serverCode,
        requestId: payload.requestId,
        message: payload.message ?? `Kitchen API request failed (${status}).`,
        cause: error,
      });
    }

    const fallbackMessage =
      error instanceof Error && error.message
        ? error.message
        : "Unable to reach the kitchen service.";
    return new KitchenApiError({
      code: "NETWORK_ERROR",
      message: fallbackMessage,
      cause: error,
    });
  }

  return new KitchenApiError({
    code: "API_ERROR",
    message:
      error instanceof Error && error.message
        ? error.message
        : "Unexpected error while communicating with kitchen service.",
    cause: error,
  });
}

export interface FetchKitchenOrdersOptions {
  signal?: AbortSignal;
  station?: KitchenStation | null;
}

export function normalizeKitchenStation(
  station?: string | null,
): KitchenStation {
  if (!station) return "ALL";
  const parsed = KitchenStationSchema.safeParse(station.trim().toUpperCase());
  return parsed.success ? parsed.data : "ALL";
}

/**
 * Fetches active kitchen order tickets from `GET /api/v1/kitchen/orders`.
 * Passes `?station=` when a specific station other than `ALL` is selected.
 */
export async function fetchKitchenOrders(
  signalOrOptions?: AbortSignal | FetchKitchenOrdersOptions,
  station?: KitchenStation | null,
): Promise<KitchenOrderTicket[]> {
  let resolvedSignal: AbortSignal | undefined;
  let resolvedStation: KitchenStation;

  if (
    signalOrOptions &&
    typeof signalOrOptions === "object" &&
    ("signal" in signalOrOptions || "station" in signalOrOptions) &&
    !(typeof AbortSignal !== "undefined" && signalOrOptions instanceof AbortSignal)
  ) {
    resolvedSignal = signalOrOptions.signal;
    resolvedStation = normalizeKitchenStation(signalOrOptions.station ?? station);
  } else {
    resolvedSignal = signalOrOptions as AbortSignal | undefined;
    resolvedStation = normalizeKitchenStation(station);
  }

  try {
    const config: {
      signal?: AbortSignal;
      params?: { station: KitchenStation };
    } = { signal: resolvedSignal };
    if (resolvedStation !== "ALL") {
      config.params = { station: resolvedStation };
    }
    const response = await apiClient.get<unknown>("/kitchen/orders", config);
    return KitchenOrdersResponseSchema.parse(response.data).map(withKitchenClock);
  } catch (error) {
    throw mapKitchenApiError(error);
  }
}

/**
 * Transitions a kitchen order ticket status via `PATCH /api/v1/kitchen/orders/{id}/status`.
 */
export async function updateKitchenStatus(
  id: string,
  kitchenStatus: KitchenStatus,
  signal?: AbortSignal,
): Promise<KitchenOrderTicket> {
  const trimmedId = id.trim();
  if (!trimmedId) {
    throw new KitchenApiError({
      code: "VALIDATION_ERROR",
      message: "Kitchen order id is required.",
    });
  }

  try {
    const body = UpdateKitchenStatusSchema.parse({ kitchenStatus });
    const response = await apiClient.patch<unknown>(
      `/kitchen/orders/${encodeURIComponent(trimmedId)}/status`,
      body,
      { signal },
    );
    return withKitchenClock(KitchenOrderTicketSchema.parse(response.data));
  } catch (error) {
    throw mapKitchenApiError(error);
  }
}

/** Advances one kitchen item without changing its sibling items. */
export async function updateKitchenItemStatus(
  ticketId: string,
  itemId: string,
  kitchenStatus: KitchenStatus,
  signal?: AbortSignal,
): Promise<KitchenOrderTicket> {
  const cleanTicketId = ticketId.trim();
  const cleanItemId = itemId.trim();
  if (!cleanTicketId || !cleanItemId) {
    throw new KitchenApiError({
      code: "VALIDATION_ERROR",
      message: "Kitchen ticket and item IDs are required.",
    });
  }

  try {
    const body = UpdateKitchenStatusSchema.parse({ kitchenStatus });
    const response = await apiClient.patch<unknown>(
      `/kitchen/orders/${encodeURIComponent(cleanTicketId)}/items/${encodeURIComponent(cleanItemId)}/status`,
      body,
      { signal },
    );
    return withKitchenClock(KitchenOrderTicketSchema.parse(response.data));
  } catch (error) {
    throw mapKitchenApiError(error);
  }
}
